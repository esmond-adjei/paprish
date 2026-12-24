"""Adds papers (fetch and parse), and builds maps (terms, extract, verify) when asked; one resumable job per paper."""

import asyncio
import hashlib
from collections.abc import Awaitable, Callable
from pathlib import Path

import structlog
from sqlalchemy.exc import IntegrityError

from papergraph import (
    Glossary,
    JobEvent,
    Lens,
    LensKind,
    PaperCreated,
    PaperGraph,
    PaperMeta,
    PaperRecord,
    PaperStatus,
)
from paprish_api.cards.decks import Decks
from paprish_api.papers import merge
from paprish_api.papers.sample import seed_graph
from paprish_api.stores import Stores
from paprish_llm import LLMError, LLMSettings, ModelSelector, Stage
from paprish_pipeline import JobRunner, meaning
from paprish_pipeline.extract.cache import StageCache
from paprish_pipeline.extract.run import extract_graph
from paprish_pipeline.extract.terms import extract_terms
from paprish_pipeline.jobs import Report
from paprish_pipeline.lens import reword
from paprish_pipeline.library import Paper
from paprish_pipeline.meaning import Vectors
from paprish_pipeline.parse import parse_pdf
from paprish_pipeline.parse.layout import MODEL_FOLDER as LAYOUT_FOLDER
from paprish_pipeline.parse.layout import Layout
from paprish_pipeline.parse.layout import download as download_layout
from paprish_pipeline.parse.layout import load as load_layout
from paprish_pipeline.parse.pdf import pdf_meta
from paprish_pipeline.rules.glossary import MODEL as RULES
from paprish_pipeline.rules.glossary import find_terms as rule_terms
from paprish_pipeline.rules.nli import MODEL_FOLDER as NLI_FOLDER
from paprish_pipeline.rules.nli import load as load_entailment
from paprish_pipeline.sources import discover
from paprish_pipeline.sources.arxiv import ArxivError, fetch_meta, fetch_pdf, parse_arxiv_id
from paprish_pipeline.sources.discover import Found
from paprish_pipeline.sources.lookup import DetailsLookupError, lookup

log = structlog.get_logger()

MODEL_SETTING = "model"
CHAT_MODEL_SETTING = "chat_model"
AUTO_MAP_SETTING = "auto_map"
# Seconds a library question waits for its own vector; a cold embedding model takes longer, and keywords answer then.
QUESTION_WAIT = 10
# The web app shows this message in place of the stage, so queued papers do not look stuck.
WAITING_TO_READ = "Waiting to read"
_STAGE_STATUS = {
    "fetching": PaperStatus.FETCHING,
    "parsing": PaperStatus.PARSING,
    "extracting": PaperStatus.EXTRACTING,
    "verifying": PaperStatus.VERIFYING,
}


def _placeholder(arxiv_id: str) -> str:
    return f"arXiv {arxiv_id}"


class Library:
    def __init__(
        self,
        stores: Stores,
        jobs: JobRunner,
        selector: ModelSelector | None = None,
        models_dir: Path | None = None,
    ) -> None:
        self.stores = stores
        self.models_dir = models_dir
        self.jobs = jobs
        self.selector = selector or ModelSelector()
        # Tests swap it for a fake so nothing reaches arXiv or OpenAlex.
        self.discover: Callable[[str], Awaitable[list[Found]]] = discover.find
        self._finding_terms: dict[str, asyncio.Task[Glossary]] = {}
        self._making_lenses: dict[tuple[str, int, str], asyncio.Task[Lens]] = {}
        self._embedding: dict[str, asyncio.Task[bool]] = {}
        self._backfill: asyncio.Task[None] | None = None
        self.active: dict[str, str] = {}
        self.progress: dict[str, JobEvent] = {}
        # The local model serves one request at a time well; extracting two papers at once only slows both.
        self._extract_gate = asyncio.Semaphore(1)
        self.auto_map = False
        self._layout: Layout | None = None
        self._layout_lock = asyncio.Lock()
        self.decks = Decks(stores, lambda: self.selector, self._extract_gate, models_dir)
        # Reading takes the CPU, so a library import reads two PDFs at a time and the app stays responsive.
        self._parse_gate = asyncio.Semaphore(2)

    def decorate(self, paper: PaperRecord) -> PaperRecord:
        job_id = self.active.get(paper.id)
        return paper.model_copy(update={"job_id": job_id, "progress": self.progress.get(paper.id) if job_id else None})

    async def get(self, paper_id: str) -> PaperRecord | None:
        paper = await self.stores.papers.get(paper_id)
        return self.decorate(paper) if paper else None

    async def papers(self, query: str | None = None) -> list[PaperRecord]:
        return [self.decorate(p) for p in await self.stores.papers.search(query)]

    async def add_arxiv(self, text: str) -> PaperCreated:
        arxiv_id = parse_arxiv_id(text)
        existing = await self.stores.papers.find(arxiv_id=arxiv_id)
        if existing:
            return await self._reuse(existing)
        try:
            paper = await self.stores.papers.create(
                title=_placeholder(arxiv_id), source="arxiv", status=PaperStatus.FETCHING, arxiv_id=arxiv_id
            )
        except IntegrityError:
            return await self._reuse(await self._just_added(arxiv_id=arxiv_id))
        job_id = self.start(paper.id, build_map=self._maps_unasked(paper))
        return PaperCreated(paper=await self._decorated(paper.id), job_id=job_id)

    async def add_upload(self, data: bytes, filename: str | None) -> PaperCreated:
        meta = await asyncio.to_thread(pdf_meta, data)
        digest = hashlib.sha256(data).hexdigest()
        existing = await self.stores.papers.find(sha256=digest)
        if existing:
            return await self._reuse(existing)
        title = meta.title or (Path(filename).stem.replace("_", " ") if filename else "Untitled paper")
        try:
            paper = await self.stores.papers.create(
                title=title, authors=meta.authors, source="upload", status=PaperStatus.PARSING, sha256=digest
            )
        except IntegrityError:
            return await self._reuse(await self._just_added(sha256=digest))
        self.stores.papers.write_pdf(paper.id, data)
        job_id = self.start(paper.id, build_map=self._maps_unasked(paper))
        return PaperCreated(paper=await self._decorated(paper.id), job_id=job_id)

    async def _just_added(self, **unique: str) -> PaperRecord:
        """The paper another window added at the same moment."""
        paper = await self.stores.papers.find(**unique)
        assert paper is not None
        return paper

    async def _reuse(self, paper: PaperRecord) -> PaperCreated:
        if paper.deleted_at:
            paper = await self.restore(paper.id)
        job_id = self.active.get(paper.id)
        if job_id is None and paper.status == PaperStatus.FAILED:
            job_id = self.retry(paper)
        return PaperCreated(paper=await self._decorated(paper.id), job_id=job_id)

    async def _decorated(self, paper_id: str) -> PaperRecord:
        return self.decorate(await self.stores.papers.require(paper_id))

    def start(self, paper_id: str, *, build_map: bool = False) -> str:
        """Fetches and parses as needed; with build_map also makes a map, a new version if one exists."""
        if paper_id in self.active:
            return self.active[paper_id]
        job = self.jobs.start(lambda report: self._process(paper_id, report, build_map))
        self.active[paper_id] = job.id
        return job.id

    async def build_map(self, paper: PaperRecord) -> str:
        """Starts a map build, shown as under way at once rather than after the job's first step."""
        if paper.has_document and paper.id not in self.active:
            await self.stores.papers.update(paper.id, status=PaperStatus.EXTRACTING, error=None)
        return self.start(paper.id, build_map=True)

    def _maps_unasked(self, paper: PaperRecord) -> bool:
        """Whether reading the paper goes on to its map; a whole Zotero library would keep the model busy for days."""
        return self.auto_map and paper.source not in ("zotero", "sample")

    def retry(self, paper: PaperRecord) -> str:
        # A paper that failed after parsing failed while building its map.
        mapping = paper.has_document and paper.source != "sample"
        return self.start(paper.id, build_map=mapping or self._maps_unasked(paper))

    async def build_maps(self, paper_ids: list[str]) -> list[PaperRecord]:
        """Queues map builds in the given order; the model gate runs them one at a time."""
        out = []
        for pid in dict.fromkeys(paper_ids):
            paper = await self.stores.papers.get(pid)
            if paper is None or paper.source == "sample":
                continue
            await self.build_map(paper)
            out.append(self.decorate(await self.stores.papers.require(pid)))
        return out

    @property
    def reader_ready(self) -> bool:
        return self._layout is not None or bool(self.models_dir and (self.models_dir / LAYOUT_FOLDER).exists())

    async def _layout_for_reading(self, report: Report) -> Layout | None:
        """The layout model, downloaded the first time; None when it cannot be had, and plain text is read."""
        if self.models_dir is None:
            return None
        folder = self.models_dir / LAYOUT_FOLDER
        async with self._layout_lock:
            if self._layout is None:
                try:
                    if (layout := await asyncio.to_thread(load_layout, folder)) is None:
                        await report("parsing", 11, "Downloading the PDF reader, once (37 MB)")
                        await asyncio.to_thread(download_layout, folder)
                        layout = await asyncio.to_thread(load_layout, folder)
                    self._layout = layout
                except Exception:
                    log.warning("the PDF reader could not be set up, reading plain text", exc_info=True)
            return self._layout

    async def set_auto_map(self, on: bool) -> None:
        await self.stores.settings.put(AUTO_MAP_SETTING, "1" if on else "0")
        self.auto_map = on

    async def cancel(self, paper_id: str) -> None:
        """Stops the paper's job. A paper that already has a map keeps it; otherwise it can be retried."""
        job_id = self.active.get(paper_id)
        if job_id is None:
            return
        await self.jobs.cancel(job_id)
        # A task cancelled before its first step never runs its own cleanup.
        self.active.pop(paper_id, None)
        paper = await self.stores.papers.require(paper_id)
        if paper.has_document:
            await self.stores.papers.update(paper_id, status=PaperStatus.READY, error=None)
        else:
            await self.stores.papers.update(paper_id, status=PaperStatus.FAILED, error="Stopped")

    async def find_terms(self, paper_id: str) -> Glossary:
        """Finds the key terms again. Asking twice waits for the same run, and leaving the page does not stop it."""
        task = self._finding_terms.get(paper_id)
        if task is None:
            task = asyncio.create_task(self._find_terms(paper_id))
            self._finding_terms[paper_id] = task
            task.add_done_callback(lambda _: self._finding_terms.pop(paper_id, None))
        return await asyncio.shield(task)

    async def _find_terms(self, paper_id: str) -> Glossary:
        doc = await self.stores.papers.document(paper_id)
        if doc is None:
            raise KeyError(paper_id)
        known = rule_terms(doc)
        if known.terms:
            await self.stores.papers.save_glossary(paper_id, known)
        async with self._extract_gate:
            glossary = await extract_terms(doc, self.selector, known)
        await self.stores.papers.save_glossary(paper_id, glossary)
        return glossary

    def _vectors_path(self, paper_id: str) -> Path | None:
        return self.models_dir.parent / "embeddings" / f"{paper_id}.npz" if self.models_dir else None

    def embed(self, paper_id: str) -> asyncio.Task[bool]:
        """Embeds a paper's sentences in the background, once; False when the model fails, and keywords do."""
        task = self._embedding.get(paper_id)
        if task is None:
            task = asyncio.create_task(self._embed(paper_id))
            self._embedding[paper_id] = task
            task.add_done_callback(lambda _: self._embedding.pop(paper_id, None))
        return task

    async def _embed(self, paper_id: str) -> bool:
        path = self._vectors_path(paper_id)
        if path is None:
            return True
        if await asyncio.to_thread(meaning.load, path, self.selector.embedding_model) is not None:
            return True
        doc = await self.stores.papers.document(paper_id)
        if doc is None or not doc.sentences:
            return True
        try:
            made = await meaning.embed_document(doc, self.selector)
        except LLMError as exc:
            log.info("no sentence vectors", paper_id=paper_id, reason=str(exc))
            return False
        await asyncio.to_thread(meaning.save, path, made)
        return True

    def embed_missing(self) -> None:
        """Gives every read paper its sentence vectors in the background, one paper at a time."""
        self._backfill = asyncio.create_task(self._embed_missing())

    async def _embed_missing(self) -> None:
        for p in await self.stores.papers.search():
            if p.has_document and not await self.embed(p.id):
                # The embedding server is down or refuses; trying the rest now would only fail too.
                return

    async def nearest(self, papers: list[Paper], question: str) -> list[tuple[str, str]] | None:
        """Sentences nearest the question in meaning, or None when vectors or the server are missing."""
        found: dict[str, Vectors] = {}
        for p in papers:
            path = self._vectors_path(p.id)
            v = await asyncio.to_thread(meaning.load, path, self.selector.embedding_model) if path else None
            if v is not None:
                found[p.id] = v
        if not found:
            return None
        try:
            q = await asyncio.wait_for(meaning.embed_question(question, self.selector), QUESTION_WAIT)
        except (LLMError, TimeoutError) as exc:
            log.info("question not embedded", reason=str(exc))
            return None
        return meaning.nearest(q, found)

    async def make_lens(self, paper_id: str, version: int, kind: LensKind) -> Lens:
        """Rewords one map version for a kind of reader; asking twice waits for the same run."""
        key = (paper_id, version, kind)
        task = self._making_lenses.get(key)
        if task is None:
            task = asyncio.create_task(self._make_lens(paper_id, version, kind))
            self._making_lenses[key] = task
            task.add_done_callback(lambda _: self._making_lenses.pop(key, None))
        return await asyncio.shield(task)

    async def _make_lens(self, paper_id: str, version: int, kind: LensKind) -> Lens:
        raw = await self.stores.maps.get(paper_id, version)
        if raw is None:
            raise KeyError(paper_id)
        lens = await reword(PaperGraph.model_validate(raw), version, kind, self.selector)
        await self.stores.lenses.save(paper_id, lens)
        return lens

    async def shutdown(self) -> None:
        backfill = [self._backfill] if self._backfill else []
        for task in [
            *self._finding_terms.values(),
            *self._making_lenses.values(),
            *self._embedding.values(),
            *backfill,
        ]:
            task.cancel()
        await self.decks.shutdown()

    async def _halt(self, paper_id: str) -> None:
        await self.cancel(paper_id)
        if task := self._finding_terms.get(paper_id):
            task.cancel()

    async def delete(self, paper_id: str) -> None:
        """Moves the paper to the trash, with all that was made in it."""
        await self._halt(paper_id)
        await self.stores.papers.trash(paper_id)

    async def restore(self, paper_id: str) -> PaperRecord:
        """Takes a paper out of the trash; one that was merged gets its highlights, notes and chats back."""
        await merge.restore(self.stores, paper_id)
        paper = await self.stores.papers.require(paper_id)
        if not paper.has_document:
            self.start(paper_id, build_map=self._maps_unasked(paper))
        return self.decorate(paper)

    async def purge(self, paper_id: str) -> None:
        await self.stores.papers.purge(paper_id)
        if vectors := self._vectors_path(paper_id):
            vectors.unlink(missing_ok=True)

    async def merge(self, keep: str, others: list[str]) -> PaperRecord:
        """Gives one copy what was made in the others, which go to the trash."""
        for other in others:
            await self._halt(other)
            await merge.merge(self.stores, keep, other)
        return await self._decorated(keep)

    async def _selector(self, model: str | None = None, chat_model: str | None = None) -> ModelSelector:
        model = model or await self.stores.settings.get(MODEL_SETTING)
        chat_model = chat_model or await self.stores.settings.get(CHAT_MODEL_SETTING)
        return ModelSelector(self.stores.connections.settings(model, chat_model))

    async def use_model(self, ref: str) -> None:
        """Raises ValueError for an unknown provider or a malformed name."""
        selector = await self._selector(model=ref)
        selector.spec(Stage.SECTION)
        await self.stores.settings.put(MODEL_SETTING, ref)
        self.selector = selector

    async def use_chat_model(self, ref: str | None) -> None:
        """None answers with the map model. Raises ValueError for an unknown provider or a malformed name."""
        if ref:
            selector = await self._selector(chat_model=ref)
            selector.spec(Stage.CHAT)
            await self.stores.settings.put(CHAT_MODEL_SETTING, ref)
        else:
            await self.stores.settings.delete(CHAT_MODEL_SETTING)
            selector = await self._selector()
        self.selector = selector

    async def chat_model(self) -> str | None:
        return await self.stores.settings.get(CHAT_MODEL_SETTING)

    async def restore_settings(self) -> None:
        await self.reload_providers()
        self.auto_map = await self.stores.settings.get(AUTO_MAP_SETTING) == "1"

    async def reload_providers(self) -> None:
        """Picks up providers and agents connected or removed in Settings."""
        store = self.stores.connections
        saved = await self.stores.settings.get(MODEL_SETTING) or await self.stores.settings.get(CHAT_MODEL_SETTING)
        removed = self.selector.settings.providers != LLMSettings().providers
        if not (saved or removed or store.all() or store.agents()):
            return
        selector = await self._selector()
        for setting in (MODEL_SETTING, CHAT_MODEL_SETTING):
            ref = await self.stores.settings.get(setting)
            if ref and ref.partition(":")[0] not in selector.settings.providers:
                await self.stores.settings.delete(setting)
                selector = await self._selector()
        self.selector = selector

    async def resume_interrupted(self) -> None:
        for paper in await self.stores.papers.search():
            if paper.status not in (PaperStatus.READY, PaperStatus.FAILED):
                log.info("resuming paper", paper_id=paper.id, status=paper.status)
                mapping = paper.status in (PaperStatus.EXTRACTING, PaperStatus.VERIFYING) and paper.source != "sample"
                self.start(paper.id, build_map=mapping or self._maps_unasked(paper))

    async def _process(self, paper_id: str, report_job: Report, build_map: bool) -> None:
        async def report(stage: str, percent: float, message: str) -> None:
            event = JobEvent(stage=stage, percent=round(min(100, max(0, percent)), 1), message=message)
            self.progress[paper_id] = event
            if stage in _STAGE_STATUS:
                await self.stores.papers.update(paper_id, status=_STAGE_STATUS[stage], error=None)
            await report_job(stage, event.percent, message)

        try:
            built = await self._pipeline(paper_id, report, build_map)
        except Exception as exc:
            message = str(exc) or type(exc).__name__
            self.progress[paper_id] = JobEvent(stage="failed", percent=100, message=message, status="failed")
            await self.stores.papers.update(paper_id, status=PaperStatus.FAILED, error=message[:500])
            raise
        else:
            message = "Map ready" if built else "Ready to read"
            self.progress[paper_id] = JobEvent(stage="ready", percent=100, message=message, status="done")
            await self.stores.papers.update(paper_id, status=PaperStatus.READY, error=None)
        finally:
            self.active.pop(paper_id, None)

    async def _look_up(self, paper: PaperRecord, report: Report) -> bool:
        """Fills in details from arXiv or Crossref when the first page names the paper, before the slow full read."""
        await report("parsing", 5, "Looking up details")
        try:
            found = await lookup(await asyncio.to_thread(self.stores.papers.pdf_path(paper.id).read_bytes))
        except DetailsLookupError as exc:
            log.warning("details lookup failed", paper_id=paper.id, error=str(exc))
            return False
        if found is None:
            return False
        await self.stores.papers.retitle(paper.id, paper.title, found.title)
        fields: dict[str, object] = {
            "authors": found.authors,
            "year": found.year,
            "venue": found.venue,
            "doi": found.doi,
            "abstract": found.abstract,
        }
        # arxiv_id is unique, and the same paper may already be in the library from arXiv.
        if found.arxiv_id and not paper.arxiv_id and await self.stores.papers.find(arxiv_id=found.arxiv_id) is None:
            fields["arxiv_id"] = found.arxiv_id
        await self.stores.papers.update(paper.id, **{k: v for k, v in fields.items() if v})
        return True

    async def _fetch(self, paper: PaperRecord, report: Report) -> None:
        if not paper.arxiv_id:
            raise FileNotFoundError("the PDF for this paper is missing")
        await report("fetching", 2, f"Downloading arXiv {paper.arxiv_id}")
        try:
            meta = await fetch_meta(paper.arxiv_id)
            await self.stores.papers.retitle(paper.id, _placeholder(paper.arxiv_id), meta.title)
            await self.stores.papers.update(
                paper.id,
                authors=meta.authors,
                year=meta.year,
                venue=meta.venue,
                abstract=meta.summary,
            )
        except ArxivError as exc:
            log.warning("arxiv metadata failed", arxiv_id=paper.arxiv_id, error=str(exc))
        data = await fetch_pdf(paper.arxiv_id)
        digest = hashlib.sha256(data).hexdigest()
        self.stores.papers.write_pdf(paper.id, data)
        # The same file may already be in the library as an upload, and sha256 is unique.
        if await self.stores.papers.find(sha256=digest) is None:
            await self.stores.papers.update(paper.id, sha256=digest)
        await report("fetching", 10, "PDF ready to read")

    async def _pipeline(self, paper_id: str, report: Report, build_map: bool) -> bool:
        """Returns whether a map was made."""
        paper = await self.stores.papers.require(paper_id)
        # Hundreds of papers may wait their turn here, so none holds its PDF in memory while it does.
        path = self.stores.papers.pdf_path(paper_id)
        if not path.exists():
            await self._fetch(paper, report)

        doc = await self.stores.papers.document(paper_id)
        if doc is None:
            found = paper.source == "upload" and await self._look_up(paper, report)
            layout = await self._layout_for_reading(report)
            if self._parse_gate.locked():
                await report("parsing", 12, WAITING_TO_READ)
            async with self._parse_gate:
                await report("parsing", 12, "Finding sentences, sections and references")
                doc = await parse_pdf(await asyncio.to_thread(path.read_bytes), layout)
            await self.stores.papers.save_document(paper_id, doc)
            self.embed(paper_id)
            fields: dict[str, object] = {"page_count": len(doc.pages)}
            if paper.source == "upload" and doc.title and not found:
                await self.stores.papers.retitle(paper_id, paper.title, doc.title)
                fields["authors"] = doc.authors
            abstract = " ".join(s.text for s in doc.sentences if s.section == "Abstract")
            if abstract and not (await self.stores.papers.require(paper_id)).abstract:
                fields["abstract"] = abstract
            await self.stores.papers.update(paper_id, **fields)
            await report("parsing", 30, f"Parsed {len(doc.sentences)} sentences on {len(doc.pages)} pages")

        paper = await self.stores.papers.require(paper_id)
        if paper.source == "sample":
            if paper.graph_version is None:
                await seed_graph(self.stores, paper, doc)
            return True
        if await self.stores.papers.glossary(paper_id) is None and (own := rule_terms(doc)).terms:
            await self.stores.papers.save_glossary(paper_id, own)
        if not build_map:
            return False
        await report("extracting", 32, "Waiting for the model" if self._extract_gate.locked() else "Starting the map")
        async with self._extract_gate:
            known = await self.stores.papers.glossary(paper_id)
            if known is None or known.model == RULES:
                await report("extracting", 33, "Finding the key terms")
                try:
                    await self.stores.papers.save_glossary(paper_id, await extract_terms(doc, self.selector, known))
                except LLMError as exc:
                    log.warning("terms pass failed", paper_id=paper_id, error=str(exc))
            paper_meta = PaperMeta(
                id=paper_id,
                title=paper.title,
                authors=paper.authors,
                year=paper.year,
                venue=paper.venue,
                arxiv_id=paper.arxiv_id,
                page_count=len(doc.pages),
            )
            entail = await asyncio.to_thread(load_entailment, self.models_dir / NLI_FOLDER) if self.models_dir else None
            cache = StageCache(self.models_dir.parent / "cache" / "stages") if self.models_dir else None
            drafted: int | None = None

            async def show_draft(draft: PaperGraph) -> None:
                nonlocal drafted
                drafted = await self.stores.maps.save(paper_id, draft, draft.provenance.model)

            graph = await extract_graph(doc, paper_meta, self.selector, report, entail, cache, show_draft)
        if drafted is None:
            await self.stores.maps.save(paper_id, graph, graph.provenance.model)
        else:
            await self.stores.maps.replace(paper_id, drafted, graph, graph.provenance.model)
        return True

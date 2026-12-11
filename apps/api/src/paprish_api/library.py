"""Adds papers (fetch and parse), and builds maps (terms, extract, verify) when asked; one resumable job per paper."""

import asyncio
import hashlib
import json
from datetime import UTC, datetime
from pathlib import Path

import structlog

from papergraph import (
    DocModel,
    Glossary,
    JobEvent,
    PaperCreated,
    PaperGraph,
    PaperMeta,
    PaperRecord,
    PaperStatus,
    Provenance,
)
from paprish_api.store import Store
from paprish_llm import LLMError, LLMSettings, ModelSelector, Stage
from paprish_pipeline import JobRunner
from paprish_pipeline.anchor import anchor_graph
from paprish_pipeline.arxiv import ArxivError, fetch_meta, fetch_pdf, parse_arxiv_id
from paprish_pipeline.extract.run import extract_graph
from paprish_pipeline.extract.terms import extract_terms
from paprish_pipeline.parse import parse_pdf
from paprish_pipeline.pdf import pdf_meta
from paprish_pipeline.runner import Report

log = structlog.get_logger()

SAMPLE_ID = "sample"
MODEL_SETTING = "model"
AUTO_MAP_SETTING = "auto_map"
_STAGE_STATUS = {
    "fetching": PaperStatus.FETCHING,
    "parsing": PaperStatus.PARSING,
    "extracting": PaperStatus.EXTRACTING,
    "verifying": PaperStatus.VERIFYING,
}


class Library:
    def __init__(self, store: Store, jobs: JobRunner, grobid_url: str, selector: ModelSelector | None = None) -> None:
        self.store = store
        self.jobs = jobs
        self.grobid_url = grobid_url
        self.selector = selector or ModelSelector()
        self._finding_terms: dict[str, asyncio.Task[Glossary]] = {}
        self.active: dict[str, str] = {}
        self.progress: dict[str, JobEvent] = {}
        # The local model serves one request at a time well; extracting two papers at once only slows both.
        self._extract_gate = asyncio.Semaphore(1)
        self.auto_map = False
        # GROBID slows to a crawl with many PDFs at once, which a library import would otherwise send.
        self._parse_gate = asyncio.Semaphore(2)

    def decorate(self, paper: PaperRecord) -> PaperRecord:
        job_id = self.active.get(paper.id)
        return paper.model_copy(update={"job_id": job_id, "progress": self.progress.get(paper.id) if job_id else None})

    async def get(self, paper_id: str) -> PaperRecord | None:
        paper = await self.store.get(paper_id)
        return self.decorate(paper) if paper else None

    async def papers(self, query: str | None = None) -> list[PaperRecord]:
        return [self.decorate(p) for p in await self.store.papers(query)]

    async def add_arxiv(self, text: str) -> PaperCreated:
        arxiv_id = parse_arxiv_id(text)
        existing = await self.store.find(arxiv_id=arxiv_id)
        if existing:
            return await self._reuse(existing)
        paper = await self.store.create_paper(
            title=f"arXiv {arxiv_id}", source="arxiv", status=PaperStatus.FETCHING, arxiv_id=arxiv_id
        )
        job_id = self.start(paper.id, build_map=self.auto_map)
        return PaperCreated(paper=await self._decorated(paper.id), job_id=job_id)

    async def add_upload(self, data: bytes, filename: str | None) -> PaperCreated:
        meta = await asyncio.to_thread(pdf_meta, data)
        digest = hashlib.sha256(data).hexdigest()
        existing = await self.store.find(sha256=digest)
        if existing:
            return await self._reuse(existing)
        title = meta.title or (Path(filename).stem.replace("_", " ") if filename else "Untitled paper")
        paper = await self.store.create_paper(
            title=title, authors=meta.authors, source="upload", status=PaperStatus.PARSING, sha256=digest
        )
        self.store.write_pdf(paper.id, data)
        job_id = self.start(paper.id, build_map=self.auto_map)
        return PaperCreated(paper=await self._decorated(paper.id), job_id=job_id)

    async def _reuse(self, paper: PaperRecord) -> PaperCreated:
        job_id = self.active.get(paper.id)
        if job_id is None and paper.status == PaperStatus.FAILED:
            job_id = self.retry(paper)
        return PaperCreated(paper=await self._decorated(paper.id), job_id=job_id)

    async def _decorated(self, paper_id: str) -> PaperRecord:
        return self.decorate(await self.store.require(paper_id))

    def start(self, paper_id: str, *, build_map: bool = False) -> str:
        """Fetches and parses as needed; with build_map also makes a map, a new version if one exists."""
        if paper_id in self.active:
            return self.active[paper_id]
        job = self.jobs.start(lambda report: self._process(paper_id, report, build_map))
        self.active[paper_id] = job.id
        return job.id

    def retry(self, paper: PaperRecord) -> str:
        # A paper that failed after parsing failed while building its map.
        return self.start(paper.id, build_map=paper.has_document and paper.source != "sample")

    async def build_maps(self, paper_ids: list[str]) -> list[PaperRecord]:
        """Queues map builds in the given order; the model gate runs them one at a time."""
        out = []
        for pid in dict.fromkeys(paper_ids):
            paper = await self.store.get(pid)
            if paper is None or paper.source == "sample":
                continue
            self.start(pid, build_map=True)
            out.append(self.decorate(await self.store.require(pid)))
        return out

    async def set_auto_map(self, on: bool) -> None:
        await self.store.put_setting(AUTO_MAP_SETTING, "1" if on else "0")
        self.auto_map = on

    async def cancel(self, paper_id: str) -> None:
        """Stops the paper's job. A paper that already has a map keeps it; otherwise it can be retried."""
        job_id = self.active.get(paper_id)
        if job_id is None:
            return
        await self.jobs.cancel(job_id)
        # A task cancelled before its first step never runs its own cleanup.
        self.active.pop(paper_id, None)
        paper = await self.store.require(paper_id)
        if paper.has_document:
            await self.store.update(paper_id, status=PaperStatus.READY, error=None)
        else:
            await self.store.update(paper_id, status=PaperStatus.FAILED, error="Stopped")

    async def find_terms(self, paper_id: str) -> Glossary:
        """Finds the key terms again. Asking twice waits for the same run, and leaving the page does not stop it."""
        task = self._finding_terms.get(paper_id)
        if task is None:
            task = asyncio.create_task(self._find_terms(paper_id))
            self._finding_terms[paper_id] = task
            task.add_done_callback(lambda _: self._finding_terms.pop(paper_id, None))
        return await asyncio.shield(task)

    async def _find_terms(self, paper_id: str) -> Glossary:
        doc = await self.store.document(paper_id)
        if doc is None:
            raise KeyError(paper_id)
        async with self._extract_gate:
            glossary = await extract_terms(doc, self.selector)
        await self.store.save_glossary(paper_id, glossary)
        return glossary

    async def shutdown(self) -> None:
        for task in list(self._finding_terms.values()):
            task.cancel()

    async def delete(self, paper_id: str) -> None:
        await self.cancel(paper_id)
        if task := self._finding_terms.get(paper_id):
            task.cancel()
        await self.store.delete(paper_id)

    async def use_model(self, ref: str) -> None:
        """Raises ValueError for an unknown provider or a malformed name."""
        selector = ModelSelector(LLMSettings(default_model=ref))
        selector.spec(Stage.SECTION)
        await self.store.put_setting(MODEL_SETTING, ref)
        self.selector = selector

    async def restore_settings(self) -> None:
        ref = await self.store.setting(MODEL_SETTING)
        if ref:
            self.selector = ModelSelector(LLMSettings(default_model=ref))
        self.auto_map = await self.store.setting(AUTO_MAP_SETTING) == "1"

    async def resume_interrupted(self) -> None:
        for paper in await self.store.papers():
            if paper.status not in (PaperStatus.READY, PaperStatus.FAILED):
                log.info("resuming paper", paper_id=paper.id, status=paper.status)
                mapping = paper.status in (PaperStatus.EXTRACTING, PaperStatus.VERIFYING)
                self.start(paper.id, build_map=mapping and paper.source != "sample")

    async def _process(self, paper_id: str, report_job: Report, build_map: bool) -> None:
        async def report(stage: str, percent: float, message: str) -> None:
            event = JobEvent(stage=stage, percent=round(min(100, max(0, percent)), 1), message=message)
            self.progress[paper_id] = event
            if stage in _STAGE_STATUS:
                await self.store.update(paper_id, status=_STAGE_STATUS[stage], error=None)
            await report_job(stage, event.percent, message)

        try:
            built = await self._pipeline(paper_id, report, build_map)
        except Exception as exc:
            message = str(exc) or type(exc).__name__
            self.progress[paper_id] = JobEvent(stage="failed", percent=100, message=message, status="failed")
            await self.store.update(paper_id, status=PaperStatus.FAILED, error=message[:500])
            raise
        else:
            message = "Map ready" if built else "Ready to read"
            self.progress[paper_id] = JobEvent(stage="ready", percent=100, message=message, status="done")
            await self.store.update(paper_id, status=PaperStatus.READY, error=None)
        finally:
            self.active.pop(paper_id, None)

    async def _pipeline(self, paper_id: str, report: Report, build_map: bool) -> bool:
        """Returns whether a map was made."""
        paper = await self.store.require(paper_id)
        path = self.store.pdf_path(paper_id)

        if not path.exists():
            if not paper.arxiv_id:
                raise FileNotFoundError("the PDF for this paper is missing")
            await report("fetching", 2, f"Downloading arXiv {paper.arxiv_id}")
            try:
                meta = await fetch_meta(paper.arxiv_id)
                await self.store.update(
                    paper_id, title=meta.title, authors=meta.authors, year=meta.year, venue=meta.venue
                )
            except ArxivError as exc:
                log.warning("arxiv metadata failed", arxiv_id=paper.arxiv_id, error=str(exc))
            data = await fetch_pdf(paper.arxiv_id)
            digest = hashlib.sha256(data).hexdigest()
            self.store.write_pdf(paper_id, data)
            # The same file may already be in the library as an upload, and sha256 is unique.
            if await self.store.find(sha256=digest) is None:
                await self.store.update(paper_id, sha256=digest)
            await report("fetching", 10, "PDF ready to read")
        data = path.read_bytes()

        doc = await self.store.document(paper_id)
        if doc is None:
            await report("parsing", 12, "Finding sentences, sections and references")
            async with self._parse_gate:
                doc = await parse_pdf(data, self.grobid_url)
            await self.store.save_document(paper_id, doc)
            fields: dict[str, object] = {"page_count": len(doc.pages)}
            if paper.source == "upload" and doc.title:
                fields["title"] = doc.title
                fields["authors"] = doc.authors
            await self.store.update(paper_id, **fields)
            await report("parsing", 30, f"Parsed {len(doc.sentences)} sentences on {len(doc.pages)} pages")

        paper = await self.store.require(paper_id)
        if paper.source == "sample":
            if paper.graph_version is None:
                await self._seed_graph(paper, doc)
            return True
        if not build_map:
            return False
        await report("extracting", 32, "Waiting for the model" if self._extract_gate.locked() else "Starting the map")
        async with self._extract_gate:
            if await self.store.glossary(paper_id) is None:
                await report("extracting", 33, "Finding the key terms")
                try:
                    await self.store.save_glossary(paper_id, await extract_terms(doc, self.selector))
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
            graph = await extract_graph(doc, paper_meta, self.selector, report)
        await self.store.save_graph(paper_id, graph, graph.provenance.model)
        return True

    async def _seed_graph(self, paper: PaperRecord, doc: DocModel) -> None:
        graph = PaperGraph.model_validate(json.loads(sample_graph_path().read_text(encoding="utf-8")))
        graph = graph.model_copy(update={"paper": graph.paper.model_copy(update={"id": paper.id})})
        anchored = anchor_graph(graph, doc)
        anchored.provenance = Provenance(
            pipeline_version=graph.provenance.pipeline_version,
            model=graph.provenance.model,
            prompt_version=graph.provenance.prompt_version,
            created_at=datetime.now(UTC),
            hand_built=True,
        )
        await self.store.save_graph(paper.id, anchored, "hand-built")

    async def seed_sample(self, data_dir: Path) -> None:
        """Puts the Attention paper in the library when its PDF is in data/samples; the PDF is never committed."""
        if await self.store.get(SAMPLE_ID):
            return
        pdf = data_dir / "samples" / "1706.03762v7.pdf"
        if not pdf.exists() or not sample_graph_path().exists():
            return
        graph = json.loads(sample_graph_path().read_text(encoding="utf-8"))["paper"]
        data = pdf.read_bytes()
        await self.store.create_paper(
            paper_id=SAMPLE_ID,
            title=graph["title"],
            authors=graph.get("authors", []),
            year=graph.get("year"),
            venue=graph.get("venue"),
            arxiv_id="1706.03762v7",
            sha256=hashlib.sha256(data).hexdigest(),
            source="sample",
            status=PaperStatus.PARSING,
        )
        self.store.write_pdf(SAMPLE_ID, data)
        self.start(SAMPLE_ID)


def sample_graph_path() -> Path:
    return Path(__file__).resolve().parents[4] / "fixtures" / "sample-papergraph.v2.json"

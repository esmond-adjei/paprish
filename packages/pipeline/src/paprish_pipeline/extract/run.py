"""DocModel to PaperGraph: section pass, synthesis, references and verify, with every quote copied by code."""

import asyncio
import statistics
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime

import structlog
from pydantic import BaseModel

from papergraph import BibEntry, DocModel, Node, NodeType, PaperGraph, PaperMeta, Provenance
from paprish_llm import LLMError, ModelSelector, Stage, StructuredRequest
from paprish_pipeline.extract.build import PLAN_LEAST, ROOT, GraphBuilder, number_found, placed_count
from paprish_pipeline.extract.cache import StageCache
from paprish_pipeline.extract.models import (
    Candidate,
    Group,
    GroupsOut,
    ReferencesOut,
    RefJudgement,
    SectionOut,
    SynthesisOut,
    VerifyOut,
)
from paprish_pipeline.extract.render import Part, render_document, split_parts
from paprish_pipeline.extract.shortlist import render_shortlist, section_bounds, shortlist
from paprish_pipeline.extract.spans import Spans
from paprish_pipeline.jobs import Report
from paprish_pipeline.prompts import prompt
from paprish_pipeline.rules.references import judge_references
from paprish_pipeline.rules.text import Idf
from paprish_pipeline.rules.verify import CONTRADICTED, ENTAILED, Entail, check, claimed_numbers, quoted_numbers

log = structlog.get_logger()

OnDraft = Callable[[PaperGraph], Awaitable[None]]

PIPELINE_VERSION = "0.4.1"
PROMPT_VERSION = "2026-12-17.1"

SECTION_LIMIT = 8
MAX_PRIOR_WORK = 14
VERIFY_CHUNK = 25
# Works the model judges: enough for it to overrule the rules on which ones the map keeps.
JUDGED_WORKS = 24
# A part still unread after this many times the typical part, and at least SLOW_FLOOR seconds, is asked again.
SLOW_FACTOR = 6
SLOW_FLOOR = 120.0
RECHECK = 5.0
# Sentences added to a point so the numbers its summary borrows from nearby are cited too.
NUMBER_SOURCES = 2


async def race[T](ask: Callable[[], Awaitable[T]], patience: Callable[[], float | None], recheck: float = RECHECK) -> T:
    """Asks again when an answer takes longer than `patience` allows, and keeps whichever answer comes first."""
    first = asyncio.ensure_future(ask())
    tasks = {first}
    try:
        start = time.monotonic()
        while not first.done():
            limit = patience()
            if limit is not None and time.monotonic() - start > limit:
                break
            await asyncio.wait(tasks, timeout=recheck)
        if first.done():
            return first.result()
        log.info("asking again after a slow answer", waited=round(time.monotonic() - start))
        tasks.add(asyncio.ensure_future(ask()))
        pending = set(tasks)
        while pending:
            done, pending = await asyncio.wait(pending, return_when=asyncio.FIRST_COMPLETED)
            for task in done:
                if task.exception() is None:
                    return task.result()
        return first.result()
    finally:
        for task in tasks:
            task.cancel()


@dataclass
class Extraction:
    doc: DocModel
    paper: PaperMeta
    selector: ModelSelector
    report: Report
    concurrency: int = 3
    entail: Entail | None = None
    cache: StageCache | None = None
    on_draft: OnDraft | None = None
    shortlist: bool = False
    fresh: bool = False
    document: str = field(init=False)
    spans: Spans = field(init=False)
    served_by: str = ""

    def __post_init__(self) -> None:
        self.document = render_document(self.doc)
        self.spans = Spans(self.doc)

    async def _ask[T: BaseModel](
        self,
        stage: Stage,
        instructions: str,
        output: type[T],
        document: str | None = None,
        took: list[float] | None = None,
    ) -> T:
        """`took` gathers how long the model needed, leaving out answers from the cache."""
        provider, spec = self.selector.for_stage(stage)
        system = prompt("system")
        document = document or self.document
        key = StageCache.key(stage.value, repr(spec), system, instructions, output, document)
        if self.cache and not self.fresh and (hit := await asyncio.to_thread(self.cache.get, key, output)):
            log.info("llm stage", stage=stage.value, served_by=hit.served_by, cached=True)
            if stage == Stage.SYNTHESIS:
                self.served_by = hit.served_by
            return hit.output
        start = time.monotonic()
        result = await provider.structured(
            StructuredRequest(instructions=instructions, output=output, document=document, system=system),
            spec,
        )
        if took is not None:
            took.append(time.monotonic() - start)
        if stage == Stage.SYNTHESIS:
            self.served_by = result.served_by
        log.info("llm stage", stage=stage.value, served_by=result.served_by, usage=vars(result.usage))
        if self.cache:
            await asyncio.to_thread(self.cache.put, key, result.output, result.served_by)
        return result.output

    async def section_pass(self, parts: list[Part]) -> list[Candidate]:
        gate = asyncio.Semaphore(self.concurrency)
        done = 0
        failures: list[LLMError] = []

        idf = Idf(s.text for s in self.doc.sentences)
        bounds = section_bounds(self.doc)
        took: list[float] = []

        def patience() -> float | None:
            cached = done - len(took) - len(failures)
            if len(took) * 2 < len(parts) - cached or len(took) < 2:
                return None
            return max(SLOW_FACTOR * statistics.median(took), SLOW_FLOOR)

        async def one(part: Part) -> list[Candidate]:
            nonlocal done
            instructions = prompt("section").format(
                part=part.name, first=part.sentences[0].id, last=part.sentences[-1].id, limit=SECTION_LIMIT
            )
            document = None
            if self.shortlist:
                shown = shortlist(part, idf, bounds)
                document = render_shortlist(self.doc.title or "", part, shown)
                instructions = prompt("section_shortlist") + "\n" + instructions
            async with gate:
                try:
                    out = await race(
                        lambda: self._ask(Stage.SECTION, instructions, SectionOut, document, took), patience
                    )
                except LLMError as exc:
                    log.warning("section pass failed", part=part.name, error=str(exc))
                    failures.append(exc)
                    out = SectionOut(candidates=[])
            done += 1
            await self.report("extracting", 35 + 30 * done / len(parts), f"Read {done} of {len(parts)} parts")
            allowed = {s.id for s in part.sentences}
            kept = []
            for c in out.candidates:
                ids = [i for i in self.spans.valid(c.sentence_ids) if i in allowed] or self.spans.valid(c.sentence_ids)
                if ids:
                    kept.append(c.model_copy(update={"sentence_ids": ids[:3]}))
            return kept

        results = await asyncio.gather(*(one(p) for p in parts))
        candidates = [c for r in results for c in r]
        if len(failures) == len(parts):
            raise LLMError(
                f"The model didn't answer. Check it under Models and Connections in Settings. ({failures[-1]})"
            ) from failures[-1]
        if not candidates:
            raise LLMError("the section pass found nothing in any part of the paper")
        return candidates

    async def run(self) -> PaperGraph:
        parts = split_parts(self.doc)
        if not parts:
            raise LLMError("This PDF has no text to read, only pictures of its pages. A map needs a copy with text.")
        await self.report("extracting", 35, "Reading the paper")
        candidates = await self.section_pass(parts)
        cids = {f"c{i + 1:02d}": c for i, c in enumerate(candidates)}

        await self.report("extracting", 68, f"Organising {len(cids)} points into a map")
        listing = "\n".join(
            f"{cid} | {c.type} | importance {c.importance:.2f} | {c.label} | {c.summary}"
            f" | cites {', '.join(c.sentence_ids)}"
            for cid, c in cids.items()
        )
        # A survey yields many times the points of a short paper, and its map may hold more of them.
        low, high = max(30, min(70, len(cids) // 5)), max(50, min(110, len(cids) // 3))
        instructions = prompt("synthesis").format(candidates=listing, low=low, high=high)
        synthesis = await self._ask(Stage.SYNTHESIS, instructions, SynthesisOut)
        synthesis = await self._replan_if_broken(synthesis, cids, instructions)
        log.info(
            "synthesis plan",
            placed=len(synthesis.placements),
            merges=len(synthesis.merges),
            relations=len(synthesis.relations),
        )
        builder = GraphBuilder(self.paper, self.spans, cids, synthesis)
        builder.arrange()
        await self.split_crowded(builder)
        builder.assemble()
        if self.on_draft:
            # Readable now; checking and cited works take the rest of the time and fill in after.
            await self.on_draft(builder.graph(self._provenance(draft=True)))

        await self.report("verifying", 80, "Checking points and placing the works it cites")
        self.cite_numbers(builder)
        await asyncio.gather(self.verify(builder), self.add_references(builder))

        graph = builder.graph(self._provenance())
        await self.report("verifying", 99, "Map ready")
        return graph

    async def _replan_if_broken(
        self, synthesis: SynthesisOut, cids: dict[str, Candidate], instructions: str
    ) -> SynthesisOut:
        if placed_count(synthesis, cids) >= PLAN_LEAST * len(cids):
            return synthesis
        log.warning("the plan placed too few points, asking again", placed=placed_count(synthesis, cids))
        try:
            again = await self._ask(Stage.SYNTHESIS, instructions + prompt("synthesis_again"), SynthesisOut)
        except LLMError as exc:
            log.warning("asking again for the plan failed", error=str(exc))
            return synthesis
        return again if placed_count(again, cids) > placed_count(synthesis, cids) else synthesis

    async def split_crowded(self, builder: GraphBuilder) -> None:
        """Has the model sort overfull topics into named groups, and those groups again while there are levels left."""
        tried: set[str] = set()
        gate = asyncio.Semaphore(self.concurrency)

        async def groups(key: str) -> tuple[str, list[Group]]:
            kids = builder.children()[key]
            points = "\n".join(f"{k} | {builder.name(k)}" for k in kids)
            low, high = max(2, len(kids) // 8), max(3, min(9, len(kids) // 3))
            instructions = prompt("regroup").format(topic=builder.name(key), points=points, low=low, high=high)
            about = f"{self.doc.title or ''}\n{builder.name(ROOT)}"
            async with gate:
                try:
                    return key, (await self._ask(Stage.SYNTHESIS, instructions, GroupsOut, about)).groups
                except LLMError as exc:
                    log.warning("splitting a topic failed", topic=builder.name(key), error=str(exc))
                    return key, []

        while todo := [k for k in builder.crowded() if k not in tried]:
            await self.report("extracting", 76, "Grouping the crowded topics")
            tried.update(todo)
            for key, found in await asyncio.gather(*(groups(k) for k in todo)):
                if not builder.split(key, found) and key == ROOT:
                    builder.split_by_type()

    def _provenance(self, draft: bool = False) -> Provenance:
        return Provenance(
            pipeline_version=PIPELINE_VERSION,
            model=self.served_by or None,
            prompt_version=PROMPT_VERSION,
            created_at=datetime.now(UTC),
            draft=draft,
        )

    async def add_references(self, builder: GraphBuilder) -> None:
        cited: dict[str, list[str]] = {}
        for s in self.doc.sentences:
            for b in s.bib_ids:
                cited.setdefault(b, []).append(s.id)
        bibs = {b.id: b for b in self.doc.bibliography if b.id in cited}
        if not bibs:
            return
        topics = "\n".join(f"{n.id} | {n.label}" for n in builder.nodes.values() if not n.synthetic)
        quoted = {
            n.id: (f"{n.label} {n.summary or ''}", {sid for sp in n.spans for sid in sp.sentence_ids})
            for n in builder.nodes.values()
            if not n.synthetic
        }
        rules = {j.bib_id: j for j in judge_references(self.doc, quoted)}
        likely = sorted(rules.values(), key=lambda j: (j.role == "background", -j.importance))[:JUDGED_WORKS]
        bibs = {j.bib_id: bibs[j.bib_id] for j in likely if j.bib_id in bibs}
        lines = []
        for bid, bib in bibs.items():
            contexts = " ; ".join(f"[{sid}] {self.spans.by_id[sid].text[:300]}" for sid in cited[bid][:3])
            lines.append(f"{bid} | {bib.label or ''} | {_bib_line(bib)} | cited in: {contexts}")
        try:
            out = await self._ask(
                Stage.REFERENCES,
                prompt("references").format(references="\n".join(lines), topics=topics),
                ReferencesOut,
                self.title,
            )
            once: dict[str, RefJudgement] = {}
            for j in out.references:
                once.setdefault(j.bib_id, j)
            judged = [j for j in once.values() if j.bib_id in bibs]
        except LLMError as exc:
            log.warning("references pass failed, judging them by rules", error=str(exc))
            judged = [j for j in rules.values() if j.bib_id in bibs]
        for j in judged:
            if (j.relates_to not in builder.nodes) and j.bib_id in rules:
                j.relates_to = rules[j.bib_id].relates_to
        # Works the paper builds on, departs from or compares against matter more to a reader than background.
        keep = [j for j in judged if j.importance >= 0.25]
        keep.sort(key=lambda j: (j.role == "background", -j.importance))
        for j in keep[:MAX_PRIOR_WORK]:
            builder.add_prior_work(
                bibs[j.bib_id], cited[j.bib_id][0], j.role, j.theme, j.importance, j.relates_to, j.note
            )

    def cite_numbers(self, builder: GraphBuilder) -> None:
        """Cites the nearest sentences in the same section that hold a number the point states but its quote lacks."""
        sections: dict[str | None, list[str]] = {}
        for s in self.doc.sentences:
            sections.setdefault(s.section, []).append(s.id)
        for n in builder.nodes.values():
            if n.synthetic or n.type == NodeType.PRIOR_WORK or not n.spans:
                continue
            pool = quoted_numbers(" ".join(sp.quote for sp in n.spans))
            # A small whole number turns up in too many sentences to point at the right one.
            wanted = {
                v
                for v in claimed_numbers(n.label, n.summary or "")
                if not number_found(v, pool) and (v >= 10 or not v.is_integer())
            }
            if not wanted:
                continue
            ids = [sid for sp in n.spans for sid in sp.sentence_ids]
            first = self.spans.order[ids[0]]
            nearby = sorted(
                (sid for sid in sections.get(self.spans.by_id[ids[0]].section, []) if sid not in ids),
                key=lambda sid: abs(self.spans.order[sid] - first),
            )
            added: list[str] = []
            for sid in nearby:
                found = {v for v in wanted if number_found(v, quoted_numbers(self.spans.by_id[sid].text))}
                if found:
                    added.append(sid)
                    wanted -= found
                if not wanted or len(added) == NUMBER_SOURCES:
                    break
            if added:
                n.spans = self.spans.build(ids + added, n.spans[0].figure_ref)

    async def verify(self, builder: GraphBuilder) -> None:
        """Rules settle numbers and plain matches, the entailment model what clearly follows, the judge the rest."""
        nodes = [n for n in builder.nodes.values() if not n.synthetic and n.type != NodeType.PRIOR_WORK]
        idf = Idf(s.text for s in self.doc.sentences)
        quote = {n.id: " ".join(s.quote for s in n.spans) for n in nodes}
        support: dict[str, tuple[float, str]] = {}
        open_: list[Node] = []
        flagged: set[str] = set()
        for n in nodes:
            c = check(n.label, n.summary or "", quote[n.id], idf)
            if c.score is not None:
                support[n.id] = (c.score, c.note)
            else:
                open_.append(n)
                if c.flagged:
                    flagged.add(n.id)
        entailed: dict[str, float] = {}
        if self.entail and open_:
            entailed = await asyncio.to_thread(self._entailment, open_, quote)
            for n in open_:
                if n.id not in flagged and entailed[n.id] >= ENTAILED:
                    support[n.id] = (round(entailed[n.id], 2), "")
            open_ = [n for n in open_ if n.id not in support]
        log.info("verify", settled=len(nodes) - len(open_), judged=len(open_))
        gate = asyncio.Semaphore(self.concurrency)

        async def judge(chunk: list[Node]) -> None:
            items = "\n".join(
                f"{n.id} | {n.label} | {n.summary or ''} | cited text: {quote[n.id][:900]}" for n in chunk
            )
            async with gate:
                try:
                    out = await self._ask(Stage.VERIFY, prompt("verify").format(items=items), VerifyOut, self.title)
                    support.update({s.id: (s.support, s.note) for s in out.items if s.id in quote})
                except LLMError as exc:
                    log.warning("verify judge failed", error=str(exc))

        await asyncio.gather(*(judge(open_[i : i + VERIFY_CHUNK]) for i in range(0, len(open_), VERIFY_CHUNK)))
        for n in open_:
            if n.id not in support and n.id in entailed:
                support[n.id] = (min(max(entailed[n.id], 0.45), 0.7), "Not clearly stated in the cited text")
        builder.apply_verification(support)

    @property
    def title(self) -> str:
        """Stands in for the paper in requests that already quote every sentence they need."""
        return f"TITLE: {self.doc.title or 'Untitled'}\n"

    def _entailment(self, nodes: list[Node], quote: dict[str, str]) -> dict[str, float]:
        """How surely the quote says the label, or else the summary; a contradiction counts as not at all."""
        assert self.entail is not None
        asks_label = [n for n in nodes if n.type not in (NodeType.QUESTION, NodeType.GIST)]
        scores = {n.id: 0.0 for n in nodes}
        for n, (yes, no) in zip(asks_label, self.entail([(quote[n.id], n.label) for n in asks_label]), strict=True):
            scores[n.id] = yes if no < CONTRADICTED else 0.0
        rest = [n for n in nodes if scores[n.id] < ENTAILED and n.summary]
        for n, (yes, no) in zip(rest, self.entail([(quote[n.id], n.summary or "") for n in rest]), strict=True):
            if no < CONTRADICTED:
                scores[n.id] = max(scores[n.id], yes)
        return scores


def _bib_line(bib: BibEntry) -> str:
    who = ", ".join(bib.authors[:3]) + (" et al." if len(bib.authors) > 3 else "")
    return f"{who} {bib.year or ''}. {bib.title or bib.raw or ''}".strip()


async def extract_graph(
    doc: DocModel,
    paper: PaperMeta,
    selector: ModelSelector,
    report: Report,
    entail: Entail | None = None,
    cache: StageCache | None = None,
    on_draft: OnDraft | None = None,
    shortlist: bool = False,
    *,
    fresh: bool = False,
) -> PaperGraph:
    """`on_draft` gets the map before checks; `shortlist` reads code-ranked sentences only; `fresh` asks anew."""
    return await Extraction(
        doc, paper, selector, report, entail=entail, cache=cache, on_draft=on_draft, shortlist=shortlist, fresh=fresh
    ).run()

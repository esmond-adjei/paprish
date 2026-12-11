"""DocModel to PaperGraph: section pass, synthesis, references and verify, with every quote copied by code."""

import asyncio
import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from importlib.resources import files

import structlog
from pydantic import BaseModel

from papergraph import (
    BibEntry,
    DocModel,
    Edge,
    EdgeType,
    Metric,
    Node,
    NodeType,
    PaperGraph,
    PaperMeta,
    Provenance,
    Reference,
    Sentence,
    SourceSpan,
    Verification,
    VerificationStatus,
)
from paprish_llm import LLMError, ModelSelector, Stage, StructuredRequest
from paprish_pipeline.extract.models import (
    BranchKey,
    Candidate,
    ReferencesOut,
    SectionOut,
    SynthesisOut,
    VerifyOut,
)
from paprish_pipeline.extract.render import Part, render_document, split_parts

log = structlog.get_logger()

PIPELINE_VERSION = "0.3.0"
PROMPT_VERSION = "2026-12-11.1"

Report = Callable[[str, float, str], Awaitable[None]]

BRANCH_OF_TYPE: dict[str, BranchKey] = {
    "question": "claims",
    "claim": "claims",
    "method": "method",
    "result": "results",
    "figure": "results",
    "limitation": "limitations",
    "definition": "definitions",
}
BRANCH_NODE: dict[BranchKey, tuple[str, NodeType]] = {
    "claims": ("a1", NodeType.CLAIM),
    "method": ("m1", NodeType.METHOD),
    "results": ("r1", NodeType.RESULT),
    "limitations": ("l1", NodeType.LIMITATION),
    "definitions": ("k1", NodeType.DEFINITION),
}
ID_PREFIX = {
    "question": "q",
    "claim": "c",
    "method": "m",
    "result": "r",
    "limitation": "l",
    "definition": "d",
    "figure": "f",
}
EDGE_OF_ROLE = {
    "builds_on": EdgeType.BUILDS_ON,
    "departs_from": EdgeType.DEPARTS_FROM,
    "compared_with": EdgeType.COMPARED_WITH,
}
SECTION_LIMIT = 6
MAX_PRIOR_WORK = 14
VERIFY_CHUNK = 25


def prompt(name: str) -> str:
    return files("paprish_pipeline").joinpath("prompts", f"{name}.md").read_text(encoding="utf-8")


def _clip(text: str, limit: int = 140) -> str:
    text = " ".join(text.split()).rstrip(".")
    return text if len(text) <= limit else text[: limit - 1].rsplit(" ", 1)[0] + "…"


@dataclass
class Spans:
    """Builds SourceSpans from sentence ids, merging neighbours, so quotes always come from the document."""

    doc: DocModel
    order: dict[str, int] = field(init=False)
    by_id: dict[str, Sentence] = field(init=False)

    def __post_init__(self) -> None:
        self.order = {s.id: i for i, s in enumerate(self.doc.sentences)}
        self.by_id = {s.id: s for s in self.doc.sentences}

    def valid(self, ids: list[str]) -> list[str]:
        seen: list[str] = []
        for sid in ids:
            sid = sid.strip().strip("[]")
            if sid in self.by_id and sid not in seen:
                seen.append(sid)
        return sorted(seen, key=self.order.__getitem__)

    def build(self, ids: list[str], figure_ref: str | None = None) -> list[SourceSpan]:
        groups: list[list[str]] = []
        for sid in self.valid(ids):
            if groups and self.order[sid] == self.order[groups[-1][-1]] + 1:
                groups[-1].append(sid)
            else:
                groups.append([sid])
        spans = []
        for g in groups:
            sents = [self.by_id[s] for s in g]
            spans.append(
                SourceSpan(
                    quote=" ".join(s.text for s in sents),
                    page=sents[0].page,
                    section=sents[0].section,
                    sentence_ids=g,
                    bboxes=[b for s in sents for b in s.bboxes],
                    figure_ref=figure_ref,
                )
            )
        return spans


@dataclass
class Extraction:
    doc: DocModel
    paper: PaperMeta
    selector: ModelSelector
    report: Report
    concurrency: int = 3
    document: str = field(init=False)
    spans: Spans = field(init=False)
    served_by: str = ""

    def __post_init__(self) -> None:
        self.document = render_document(self.doc)
        self.spans = Spans(self.doc)

    async def _ask[T: BaseModel](self, stage: Stage, instructions: str, output: type[T]) -> T:
        provider, spec = self.selector.for_stage(stage)
        result = await provider.structured(
            StructuredRequest(
                instructions=instructions, output=output, document=self.document, system=prompt("system")
            ),
            spec,
        )
        if stage == Stage.SYNTHESIS:
            self.served_by = result.served_by
        log.info("llm stage", stage=stage.value, served_by=result.served_by, usage=vars(result.usage))
        return result.output

    async def section_pass(self, parts: list[Part]) -> list[Candidate]:
        gate = asyncio.Semaphore(self.concurrency)
        done = 0

        async def one(part: Part) -> list[Candidate]:
            nonlocal done
            async with gate:
                try:
                    out = await self._ask(
                        Stage.SECTION,
                        prompt("section").format(
                            part=part.name,
                            first=part.sentences[0].id,
                            last=part.sentences[-1].id,
                            limit=SECTION_LIMIT,
                        ),
                        SectionOut,
                    )
                except LLMError as exc:
                    log.warning("section pass failed", part=part.name, error=str(exc))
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
        if not candidates:
            raise LLMError("the section pass found nothing in any part of the paper")
        return candidates

    async def run(self) -> PaperGraph:
        parts = split_parts(self.doc)
        await self.report("extracting", 35, f"Reading {len(parts)} parts of the paper")
        candidates = await self.section_pass(parts)
        cids = {f"c{i + 1:02d}": c for i, c in enumerate(candidates)}

        await self.report("extracting", 68, f"Organising {len(cids)} points into a map")
        listing = "\n".join(
            f"{cid} | {c.type} | importance {c.importance:.2f} | {c.label} | {c.summary}"
            f" | cites {', '.join(c.sentence_ids)}"
            for cid, c in cids.items()
        )
        synthesis = await self._ask(Stage.SYNTHESIS, prompt("synthesis").format(candidates=listing), SynthesisOut)
        log.info(
            "synthesis plan",
            placed=len(synthesis.placements),
            merges=len(synthesis.merges),
            relations=len(synthesis.relations),
        )
        builder = GraphBuilder(self.paper, self.spans, cids, synthesis)
        builder.assemble()

        await self.report("extracting", 80, "Placing the works it cites")
        await self.add_references(builder)

        await self.report("verifying", 88, "Checking every point against its source")
        await self.verify(builder)

        graph = builder.graph(
            Provenance(
                pipeline_version=PIPELINE_VERSION,
                model=self.served_by or None,
                prompt_version=PROMPT_VERSION,
                created_at=datetime.now(UTC),
            )
        )
        await self.report("verifying", 99, "Map ready")
        return graph

    async def add_references(self, builder: GraphBuilder) -> None:
        cited: dict[str, list[str]] = {}
        for s in self.doc.sentences:
            for b in s.bib_ids:
                cited.setdefault(b, []).append(s.id)
        bibs = {b.id: b for b in self.doc.bibliography if b.id in cited}
        if not bibs:
            return
        lines = []
        for bid, bib in bibs.items():
            contexts = " ; ".join(f"[{sid}] {self.spans.by_id[sid].text[:220]}" for sid in cited[bid][:2])
            lines.append(f"{bid} | {bib.label or ''} | {_bib_line(bib)} | cited in: {contexts}")
        topics = "\n".join(f"{n.id} | {n.label}" for n in builder.nodes.values() if not n.synthetic)
        try:
            out = await self._ask(
                Stage.REFERENCES,
                prompt("references").format(references="\n".join(lines), topics=topics),
                ReferencesOut,
            )
        except LLMError as exc:
            log.warning("references pass failed", error=str(exc))
            return
        judged = [j for j in out.references if j.bib_id in bibs]
        # Works the paper builds on, departs from or compares against matter more to a reader than background.
        keep = [j for j in judged if j.importance >= 0.25]
        keep.sort(key=lambda j: (j.role == "background", -j.importance))
        for j in keep[:MAX_PRIOR_WORK]:
            builder.add_prior_work(
                bibs[j.bib_id], cited[j.bib_id][0], j.role, j.theme, j.importance, j.relates_to, j.note
            )

    async def verify(self, builder: GraphBuilder) -> None:
        nodes = [n for n in builder.nodes.values() if not n.synthetic and n.type != NodeType.PRIOR_WORK]
        support: dict[str, tuple[float, str]] = {}
        for i in range(0, len(nodes), VERIFY_CHUNK):
            chunk = nodes[i : i + VERIFY_CHUNK]
            items = "\n".join(
                f"{n.id} | {n.label} | {n.summary or ''} | cited text: {' '.join(s.quote for s in n.spans)[:900]}"
                for n in chunk
            )
            try:
                out = await self._ask(Stage.VERIFY, prompt("verify").format(items=items), VerifyOut)
                support.update({s.id: (s.support, s.note) for s in out.items})
            except LLMError as exc:
                log.warning("verify judge failed", error=str(exc))
        builder.apply_verification(support)


_CID = re.compile(r"^\s*c?0*(\d+)\s*$", re.IGNORECASE)


def _cid(value: str) -> str:
    """Models often drop the zero padding ('c7' for 'c07')."""
    m = _CID.match(value)
    return f"c{int(m.group(1)):02d}" if m else value.strip()


def _bib_line(bib: BibEntry) -> str:
    who = ", ".join(bib.authors[:3]) + (" et al." if len(bib.authors) > 3 else "")
    return f"{who} {bib.year or ''}. {bib.title or bib.raw or ''}".strip()


def _authors_display(authors: list[str]) -> str | None:
    if not authors:
        return None
    last = authors[0].split()[-1]
    return (
        last if len(authors) == 1 else f"{last} and {authors[1].split()[-1]}" if len(authors) == 2 else f"{last} et al."
    )


_NUMBER = re.compile(r"(\d+(?:,\d{3})*(?:\.\d+)?)\s*([KkMB])?\b")
_SCALE = {"k": 1e3, "K": 1e3, "M": 1e6, "B": 1e9}


def _numbers_in(text: str) -> set[float]:
    """Every number in the text, also scaled when written like '40K' or '4.5M'."""
    out = set()
    for m in _NUMBER.finditer(text):
        value = float(m.group(1).replace(",", ""))
        out.add(value)
        if m.group(2):
            out.add(value * _SCALE[m.group(2)])
    return out


def _number_found(value: float, numbers: set[float]) -> bool:
    candidates = {value, value * 100, value / 100}
    return any(abs(n - v) <= max(1e-9, abs(v) * 1e-3) for n in numbers for v in candidates)


class GraphBuilder:
    """Turns the synthesis plan into a valid contains tree; candidates the plan misplaces go by their type."""

    def __init__(self, paper: PaperMeta, spans: Spans, cids: dict[str, Candidate], plan: SynthesisOut) -> None:
        self.paper = paper
        self.spans = spans
        self.cids = cids
        self.plan = plan
        self.nodes: dict[str, Node] = {}
        self.edges: list[Edge] = []
        self.final_id: dict[str, str] = {}
        self._counters: dict[str, int] = {"q": 1, "m": 1, "r": 1, "l": 1}

    def _new_id(self, prefix: str) -> str:
        self._counters[prefix] = self._counters.get(prefix, 0) + 1
        return f"{prefix}{self._counters[prefix]}"

    def _edge(
        self, source: str, target: str, type_: EdgeType, rationale: str | None = None, confidence: float = 1.0
    ) -> None:
        if source == target or source not in self.nodes or target not in self.nodes:
            return
        if any(e.source == source and e.target == target and e.type == type_ for e in self.edges):
            return
        self.edges.append(
            Edge(
                id=f"e{len(self.edges) + 1}",
                source=source,
                target=target,
                type=type_,
                rationale=rationale or None,
                confidence=confidence,
            )
        )

    def _lead_spans(self, ids: list[str], fallback: int) -> list[SourceSpan]:
        spans = self.spans.build(ids[:3])
        if spans:
            return spans
        abstract = [s.id for s in self.spans.doc.sentences if s.section == "Abstract"] or [
            s.id for s in self.spans.doc.sentences
        ]
        return self.spans.build([abstract[min(fallback, len(abstract) - 1)]])

    def assemble(self) -> None:
        plan = self.plan
        self.nodes["g0"] = Node(
            id="g0",
            type=NodeType.GIST,
            label=_clip(plan.gist.label),
            summary=plan.gist.summary,
            importance=1.0,
            spans=self._lead_spans(plan.gist.sentence_ids, 2),
        )
        self.nodes["q1"] = Node(
            id="q1",
            type=NodeType.QUESTION,
            label=_clip(plan.question.label),
            summary=plan.question.summary,
            importance=0.95,
            spans=self._lead_spans(plan.question.sentence_ids, 0),
        )
        self._edge("g0", "q1", EdgeType.CONTAINS)

        dropped: dict[str, str] = {}
        for m in plan.merges:
            keep = _cid(m.keep)
            if keep in self.cids:
                for d in map(_cid, m.drop):
                    if d in self.cids and d != keep and d not in dropped and keep not in dropped:
                        dropped[d] = keep
        placements = {}
        for p in plan.placements:
            pid = _cid(p.id)
            if pid in self.cids and pid not in dropped:
                parent_key = p.parent.strip() if p.parent.strip() in BRANCH_NODE else _cid(p.parent)
                placements[pid] = p.model_copy(update={"id": pid, "parent": parent_key})
        trust_plan = len(placements) >= 0.3 * len(self.cids)

        parent: dict[str, str] = {}
        for cid, cand in self.cids.items():
            if cid in dropped:
                continue
            placed = placements.get(cid)
            if placed is None:
                if trust_plan and cand.importance < 0.35:
                    continue
                parent[cid] = BRANCH_OF_TYPE[cand.type]
                continue
            target = dropped.get(placed.parent, placed.parent)
            parent[cid] = (
                target
                if (target in BRANCH_NODE or target in self.cids) and target != cid
                else BRANCH_OF_TYPE[cand.type]
            )
        for cid in list(parent):
            seen = {cid}
            cur = parent[cid]
            while cur not in BRANCH_NODE:
                if cur in seen or cur not in parent:
                    parent[cid] = BRANCH_OF_TYPE[self.cids[cid].type]
                    break
                seen.add(cur)
                cur = parent[cur]

        for cid in parent:
            cand = self.cids[cid]
            plan_entry = placements.get(cid)
            nid = self._new_id(ID_PREFIX[cand.type])
            self.final_id[cid] = nid
            figure_kind = None
            if cand.type == "figure":
                ref = (cand.figure_ref or "").lower()
                figure_kind = "table" if "table" in ref else "equation" if ref.startswith("eq") else "figure"
            metrics = []
            for mo in cand.metrics:
                mspan = self.spans.build([mo.sentence_id]) if mo.sentence_id else []
                metrics.append(
                    Metric(
                        name=mo.name,
                        value=mo.value,
                        unit=mo.unit,
                        dataset=mo.dataset,
                        higher_is_better=mo.higher_is_better,
                        baseline_name=mo.baseline_name,
                        baseline_value=mo.baseline_value,
                        span=mspan[0] if mspan else None,
                    )
                )
            self.nodes[nid] = Node(
                id=nid,
                type=NodeType(cand.type),
                label=_clip(cand.label),
                summary=cand.summary or None,
                importance=round(plan_entry.importance if plan_entry else cand.importance, 2),
                contribution=plan_entry.contribution if plan_entry else cand.contribution,
                spans=self.spans.build(cand.sentence_ids, cand.figure_ref),
                metrics=metrics,
                artifact_kind=figure_kind,
            )

        branch = {cid: self._branch_of(cid, parent) for cid in parent}
        for key in ("claims", "method", "results", "limitations", "definitions"):
            members = [self.nodes[self.final_id[c]].importance for c in parent if branch[c] == key]
            if not members:
                continue
            gid, gtype = BRANCH_NODE[key]
            self.nodes[gid] = Node(
                id=gid,
                type=gtype,
                label=_clip(getattr(self.plan.branches, key)),
                importance=round(max(members), 2),
                synthetic=True,
                verification=Verification(status=VerificationStatus.NOT_APPLICABLE),
            )
            self._edge("g0", gid, EdgeType.CONTAINS)
        for cid, target in parent.items():
            source = BRANCH_NODE[target][0] if target in BRANCH_NODE else self.final_id[target]
            self._edge(source, self.final_id[cid], EdgeType.CONTAINS)

        for r in self.plan.relations:
            s = self.final_id.get(dropped.get(_cid(r.source), _cid(r.source)))
            t = self.final_id.get(dropped.get(_cid(r.target), _cid(r.target)))
            if s and t:
                self._edge(s, t, EdgeType(r.type), r.rationale)

    def _branch_of(self, cid: str, parent: dict[str, str]) -> str:
        cur = parent[cid]
        while cur not in BRANCH_NODE:
            cur = parent[cur]
        return cur

    def add_prior_work(
        self,
        bib: BibEntry,
        citing_sentence: str,
        role: str,
        theme: str,
        importance: float,
        relates_to: str | None,
        note: str,
    ) -> None:
        spans = self.spans.build([citing_sentence])
        if not spans:
            return
        if "p0" not in self.nodes:
            self.nodes["p0"] = Node(
                id="p0",
                type=NodeType.PRIOR_WORK,
                label="Prior work",
                importance=0.6,
                synthetic=True,
                verification=Verification(status=VerificationStatus.NOT_APPLICABLE),
            )
            self._edge("g0", "p0", EdgeType.CONTAINS)
        nid = self._new_id("pw")
        display = _authors_display(bib.authors)
        label = bib.title or bib.raw or display or bib.label or bib.id
        self.nodes[nid] = Node(
            id=nid,
            type=NodeType.PRIOR_WORK,
            label=_clip(label, 120),
            summary=note or None,
            importance=round(importance, 2),
            spans=spans,
            reference=Reference(
                title=bib.title,
                authors=bib.authors,
                authors_display=display,
                year=bib.year,
                venue=bib.venue,
                ref_label=bib.label,
                doi=bib.doi,
                arxiv_id=bib.arxiv_id,
                theme=theme or None,
            ),
            # The quote is the sentence that cites it, copied from the document, so the citation is checked by code.
            verification=Verification(status=VerificationStatus.VERIFIED, quote_match=1.0, note="Cited in the paper"),
        )
        self._edge("p0", nid, EdgeType.CONTAINS)
        if role in EDGE_OF_ROLE:
            source = relates_to if relates_to in self.nodes and relates_to != nid else "g0"
            self._edge(source, nid, EDGE_OF_ROLE[role], note or None)

    def apply_verification(self, support: dict[str, tuple[float, str]]) -> None:
        for node in self.nodes.values():
            if node.synthetic or node.type == NodeType.PRIOR_WORK:
                continue
            text = " ".join(s.quote for s in node.spans)
            numbers_ok: bool | None = None
            missing: list[str] = []
            if node.metrics:
                pool = _numbers_in(text + " " + " ".join(m.span.quote for m in node.metrics if m.span))
                missing = [f"{m.value:g}" for m in node.metrics if not _number_found(m.value, pool)]
                numbers_ok = not missing
            score, note = support.get(node.id, (None, ""))
            if score is None:
                status = VerificationStatus.UNVERIFIED
            elif score >= 0.75 and numbers_ok is not False:
                status = VerificationStatus.VERIFIED
            elif score >= 0.45:
                status = VerificationStatus.PARTIAL
            else:
                status = VerificationStatus.FAILED
            if numbers_ok is False and status == VerificationStatus.VERIFIED:
                status = VerificationStatus.PARTIAL
            if missing and not note:
                note = f"Not in the cited text: {', '.join(missing)}"
            node.verification = Verification(
                status=status, quote_match=1.0, support=score, numbers_checked=numbers_ok, note=note or None
            )

    def graph(self, provenance: Provenance) -> PaperGraph:
        return PaperGraph(
            paper=self.paper,
            root_id="g0",
            nodes=list(self.nodes.values()),
            edges=self.edges,
            provenance=provenance,
        )


async def extract_graph(doc: DocModel, paper: PaperMeta, selector: ModelSelector, report: Report) -> PaperGraph:
    return await Extraction(doc, paper, selector, report).run()

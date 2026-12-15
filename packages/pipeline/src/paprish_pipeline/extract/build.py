"""The synthesis plan to a PaperGraph: a valid contains tree, prior work, and verification from the judge's scores."""

import re

from papergraph import (
    BibEntry,
    Edge,
    EdgeType,
    Metric,
    Node,
    NodeType,
    PaperGraph,
    PaperMeta,
    Provenance,
    Reference,
    SourceSpan,
    Verification,
    VerificationStatus,
)
from paprish_pipeline.extract.models import BranchKey, Candidate, SynthesisOut
from paprish_pipeline.extract.spans import Spans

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
# For a branch the model left unnamed, so one blank name does not fail the map.
BRANCH_NAME: dict[BranchKey, str] = {
    "claims": "Claims",
    "method": "Method",
    "results": "Results",
    "limitations": "Limitations",
    "definitions": "Definitions",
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


def _clip(text: str, limit: int = 140) -> str:
    text = " ".join(text.split()).rstrip(".")
    return text if len(text) <= limit else text[: limit - 1].rsplit(" ", 1)[0] + "…"


_CID = re.compile(r"^\s*c?0*(\d+)\s*$", re.IGNORECASE)


def _cid(value: str) -> str:
    """Models often drop the zero padding ('c7' for 'c07')."""
    m = _CID.match(value)
    return f"c{int(m.group(1)):02d}" if m else value.strip()


def _authors_display(authors: list[str]) -> str | None:
    if not authors:
        return None
    last = authors[0].split()[-1]
    return (
        last if len(authors) == 1 else f"{last} and {authors[1].split()[-1]}" if len(authors) == 2 else f"{last} et al."
    )


# A number may touch its unit ("2.45x", "83µW"); only a following digit or decimal point would extend it.
_NUMBER = re.compile(
    r"(?<![\w.])([-\u2212]?)(\d+(?:,\d{3})*(?:\.\d+)?)(?:[eE]([-\u2212+]?\d+))?(?:\s*([KkMB])(?![A-Za-z]))?(?![\d.]\d)"
)
_SCALE = {"k": 1e3, "K": 1e3, "M": 1e6, "B": 1e9}
_CARDINALS = """zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen
sixteen seventeen eighteen nineteen twenty"""
_WORDS = {w: float(i) for i, w in enumerate(_CARDINALS.split())} | {
    "thirty": 30,
    "forty": 40,
    "fifty": 50,
    "hundred": 100,
    "thousand": 1e3,
    "million": 1e6,
    "billion": 1e9,
}
_WORD = re.compile(r"\b(" + "|".join(_WORDS) + r")\b", re.IGNORECASE)


def numbers_in(text: str, words: bool = False) -> set[float]:
    """Every number in the text, also scaled like '40K'; `words` adds ones spelled out, for searching cited text."""
    out = set()
    for m in _NUMBER.finditer(text):
        value = float(m.group(2).replace(",", ""))
        if m.group(3):
            value *= 10 ** int(m.group(3).replace("\u2212", "-"))
        if m.group(1):
            value = -value
        out.add(value)
        if m.group(4):
            out.add(value * _SCALE[m.group(4)])
    if words:
        out.update(_WORDS[w.lower()] for w in _WORD.findall(text))
    return out


def number_found(value: float, numbers: set[float]) -> bool:
    """Also as a percentage or a fraction, and either sign: a drop of 20% may be stored as -20."""
    candidates = {v * sign for v in (value, value * 100, value / 100) for sign in (1, -1)}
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
                label=_clip(getattr(self.plan.branches, key)) or BRANCH_NAME[key],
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
                pool = numbers_in(text + " " + " ".join(m.span.quote for m in node.metrics if m.span), words=True)
                # A value of 0 is how the model fills a metric that has no number; it is not a claim to check.
                missing = [f"{m.value:g}" for m in node.metrics if m.value and not number_found(m.value, pool)]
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

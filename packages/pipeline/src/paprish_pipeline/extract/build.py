"""The synthesis plan to a PaperGraph: a valid contains tree, prior work, and verification from the judge's scores."""

import math
import re
from collections import Counter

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
from paprish_pipeline.extract.models import Candidate, Group, Placement, SynthesisOut
from paprish_pipeline.extract.spans import Spans

ROOT = "root"
# The main claim is at depth 0, so a map has at most five levels.
MAX_DEPTH = 4
# Beyond this many points directly under one topic, or main branches around the centre, the map is hard to scan.
CROWDED = 8
CROWDED_ROOT = 12
# A plan placing fewer of the candidates than this share is broken, often by a malformed answer.
PLAN_LEAST = 0.3
# Real merges gather up to about six repeats; one dropping more lumps distinct points together.
MERGE_MOST = 8
# For a plan without usable topics, so a poor answer does not fail the map.
TOPIC_OF_TYPE = {
    "question": "Claims",
    "claim": "Claims",
    "method": "Method",
    "result": "Results",
    "figure": "Results",
    "limitation": "Limitations",
    "definition": "Definitions",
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
_TENS = "thirty forty fifty sixty seventy eighty ninety"
_WORDS = {w: float(i) for i, w in enumerate(_CARDINALS.split())} | {
    **{w: 10.0 * i for i, w in enumerate(_TENS.split(), 3)},
    "hundred": 100,
    "thousand": 1e3,
    "million": 1e6,
    "billion": 1e9,
}
_WORD = re.compile(r"\b(" + "|".join(_WORDS) + r")\b", re.IGNORECASE)
_PHRASE = re.compile(rf"{_WORD.pattern}(?:[-\s]+(?:and\s+)?{_WORD.pattern})+", re.IGNORECASE)
_RAISED = re.compile("[\u2070\u00b9\u00b2\u00b3\u2074-\u2079\u207a\u207b]+")
_LEVEL = str.maketrans(
    "\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079\u207a\u207b\u2212\u2013", "0123456789+---"
)
# Raised digits come out of a PDF level with the text, so "3 x 10-4" and, after a factor, "3 x 105" are powers.
_POWER = re.compile(
    r"(?:(\d+(?:\.\d+)?)\s*[\u00d7x\u00b7\u22c5*]\s*)?(?<![\d.])10"
    r"(?:\s*\^\s*\{?\s*([-+]?\d{1,3})|(-\d{1,2})|(?(1)([1-9]\d?)|(?!)))(?!\.?\d)"
)


def _powers(text: str) -> set[float]:
    level = _RAISED.sub(lambda m: f"^{m[0]}", text).translate(_LEVEL)
    return {float(f"{m[1] or 1}e{m[2] or m[3] or m[4]}") for m in _POWER.finditer(level)}


def _spelled(phrase: str) -> float:
    total = part = 0.0
    for value in (_WORDS[w.lower()] for w in _WORD.findall(phrase)):
        if value >= 1000:
            total, part = total + (part or 1) * value, 0.0
        else:
            part = (part or 1) * value if value == 100 else part + value
    return total + part


def numbers_in(text: str, words: bool = False) -> set[float]:
    """Every number in the text, also scaled like '40K'; `words` adds powers and spelled ones, for cited text."""
    out = set()
    for m in _NUMBER.finditer(text):
        value = float(f"{m[2].replace(',', '')}e{(m[3] or '0').replace('\u2212', '-')}")
        if m.group(1):
            value = -value
        out.add(value)
        if m.group(4):
            out.add(value * _SCALE[m.group(4)])
    if words:
        out.update(_WORDS[w.lower()] for w in _WORD.findall(text))
        out.update(_spelled(m[0]) for m in _PHRASE.finditer(text))
        out.update(_powers(text))
    return {v for v in out if math.isfinite(v)}


def number_found(value: float, numbers: set[float]) -> bool:
    """Also as a percentage or a fraction, and either sign: a drop of 20% may be stored as -20."""
    candidates = {v * sign for v in (value, value * 100, value / 100) for sign in (1, -1)}
    return any(abs(n - v) <= max(1e-9, abs(v) * 1e-3) for n in numbers for v in candidates)


def placed_count(plan: SynthesisOut, cids: dict[str, Candidate]) -> int:
    return len({_cid(p.id) for p in plan.placements} & cids.keys())


class GraphBuilder:
    """Turns the synthesis plan into a valid contains tree: `arrange`, `split` what is crowded, then `assemble`."""

    def __init__(self, paper: PaperMeta, spans: Spans, cids: dict[str, Candidate], plan: SynthesisOut) -> None:
        self.paper = paper
        self.spans = spans
        self.cids = cids
        self.plan = plan
        self.nodes: dict[str, Node] = {}
        self.edges: list[Edge] = []
        self.final_id: dict[str, str] = {}
        self.topics: dict[str, str] = {}
        self.parent: dict[str, str] = {}
        self._dropped: dict[str, str] = {}
        self._placements: dict[str, Placement] = {}
        self._counters: dict[str, int] = {"q": 1}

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

    def arrange(self) -> None:
        """Gives every topic and kept candidate a parent, repairing what the plan got wrong."""
        dropped = self._dropped
        for m in self.plan.merges:
            keep = _cid(m.keep)
            if keep in self.cids and len(m.drop) <= MERGE_MOST:
                for d in map(_cid, m.drop):
                    if d in self.cids and d != keep and d not in dropped and keep not in dropped:
                        dropped[d] = keep
        for t in self.plan.topics:
            tid = t.id.strip()
            if tid and tid != ROOT and _cid(tid) not in self.cids and _clip(t.label):
                self.topics[tid] = _clip(t.label)
                self.parent[tid] = t.parent.strip()
        for tid in self.topics:
            if self.parent[tid] not in self.topics or self._loops(tid):
                self.parent[tid] = ROOT

        for p in self.plan.placements:
            pid = _cid(p.id)
            if pid in self.cids and pid not in dropped:
                self._placements[pid] = p.model_copy(update={"id": pid})
        trust_plan = placed_count(self.plan, self.cids) >= PLAN_LEAST * len(self.cids)
        kept = [
            cid
            for cid, cand in self.cids.items()
            if cid not in dropped and (cid in self._placements or not trust_plan or cand.importance >= 0.35)
        ]
        for cid in kept:
            if placed := self._placements.get(cid):
                key = placed.parent.strip()
                target = key if key in self.topics or key == ROOT else dropped.get(_cid(key), _cid(key))
                if target in self.topics or target == ROOT or (target in kept and target != cid):
                    self.parent[cid] = target
        for cid in kept:
            if cid in self.parent and self._loops(cid):
                del self.parent[cid]
        settled = [cid for cid in kept if cid in self.parent and not self._loops(cid)]
        for cid in kept:
            if cid not in settled:
                self.parent[cid] = self._home(cid, settled)
        self._tidy()

    def _loops(self, key: str) -> bool:
        """Whether going up from here never reaches the root."""
        seen = {key}
        cur = self.parent.get(key, "")
        while cur != ROOT:
            if cur in seen or cur not in self.parent:
                return True
            seen.add(cur)
            cur = self.parent[cur]
        return False

    def _home(self, cid: str, settled: list[str]) -> str:
        """The topic of the nearest placed point in the paper, of the same type if there is one."""
        cand = self.cids[cid]

        def at(c: str) -> int:
            ids = self.spans.valid(self.cids[c].sentence_ids)
            return self.spans.order[ids[0]] if ids else 0

        under = {c: t for c in settled if (t := self._topic_of(c))}
        if under:
            near = min(under, key=lambda c: (self.cids[c].type != cand.type, abs(at(c) - at(cid))))
            return under[near]
        label = TOPIC_OF_TYPE[cand.type]
        self.topics.setdefault(label, label)
        self.parent.setdefault(label, ROOT)
        return label

    def _topic_of(self, key: str) -> str | None:
        while key not in self.topics:
            if key == ROOT:
                return None
            key = self.parent[key]
        return key

    def children(self) -> dict[str, list[str]]:
        out: dict[str, list[str]] = {}
        for key, above in self.parent.items():
            out.setdefault(above, []).append(key)
        return out

    def depth(self, key: str) -> int:
        n = 0
        while key != ROOT:
            key, n = self.parent[key], n + 1
        return n

    def name(self, key: str) -> str:
        return self.plan.gist.label if key == ROOT else self.topics.get(key) or self.cids[key].label

    def _tidy(self) -> None:
        self._prune()
        for key in sorted(self.parent, key=self.depth):
            while self.depth(key) > MAX_DEPTH:
                self.parent[key] = self.parent[self.parent[key]]
        self._prune()

    def _prune(self) -> None:
        """Removes empty topics, topics of one, and a lone topic holding the whole map."""
        changed = True
        while changed:
            changed = False
            kids = self.children()
            for tid in list(self.topics):
                inside = kids.get(tid, [])
                if len(inside) < 2 or kids[ROOT] == [tid]:
                    for k in inside:
                        self.parent[k] = self.parent[tid]
                    del self.topics[tid], self.parent[tid]
                    changed = True
                    break

    def crowded(self) -> list[str]:
        """Topics and points with too much directly under them, where there is still a level to split into."""
        return [
            key
            for key, kids in self.children().items()
            if len(kids) > (CROWDED_ROOT if key == ROOT else CROWDED) and self.depth(key) <= MAX_DEPTH - 2
        ]

    def split_by_type(self) -> None:
        """Groups what is around the centre when the model could not, as a last resort."""
        loose: dict[str, list[str]] = {}
        for k in self.children()[ROOT]:
            if k in self.cids:
                loose.setdefault(TOPIC_OF_TYPE[self.cids[k].type], []).append(k)
        self.split(ROOT, [Group(label=label, members=ids) for label, ids in loose.items()])

    def split(self, key: str, groups: list[Group]) -> bool:
        """Moves points under one parent into named groups; false when the groups would not help."""
        left = {k: k for k in self.children().get(key, [])}
        total = len(left)
        usable: list[tuple[str, list[str]]] = []
        for g in groups:
            ids = [
                left.pop(k)
                for k in dict.fromkeys(m.strip() if m.strip() in left else _cid(m) for m in g.members)
                if k in left
            ]
            if len(ids) >= 2 and len(ids) < total and _clip(g.label):
                usable.append((_clip(g.label), ids))
        if not usable:
            return False
        for label, ids in usable:
            tid = f"g{len(self.topics) + 1}"
            while tid in self.parent:
                tid += "x"
            self.topics[tid] = label
            self.parent[tid] = key
            for k in ids:
                self.parent[k] = tid
        self._tidy()
        return True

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

        parent = {k: v for k, v in self.parent.items() if k in self.cids}
        for cid in parent:
            cand = self.cids[cid]
            plan_entry = self._placements.get(cid)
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

        kids = self.children()
        for tid, label in self.topics.items():
            inside = [self.nodes[self.final_id[c]] for c in self._points(tid, kids)]
            nid = self._new_id("t")
            self.final_id[tid] = nid
            kind = Counter(n.type for n in inside).most_common(1)[0][0]
            self.nodes[nid] = Node(
                id=nid,
                type=NodeType.RESULT if kind == NodeType.FIGURE else kind,
                label=label,
                importance=max(n.importance for n in inside),
                synthetic=True,
                verification=Verification(status=VerificationStatus.NOT_APPLICABLE),
            )
        for key, above in self.parent.items():
            self._edge("g0" if above == ROOT else self.final_id[above], self.final_id[key], EdgeType.CONTAINS)

        for r in self.plan.relations:
            s = self.final_id.get(self._dropped.get(_cid(r.source), _cid(r.source)))
            t = self.final_id.get(self._dropped.get(_cid(r.target), _cid(r.target)))
            if s and t:
                self._edge(s, t, EdgeType(r.type), r.rationale)

    def _points(self, key: str, kids: dict[str, list[str]]) -> list[str]:
        """Every candidate below a topic."""
        out = []
        for k in kids.get(key, []):
            if k in self.cids:
                out.append(k)
            out += self._points(k, kids)
        return out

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

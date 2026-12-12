"""Finds a quote in a DocModel: its sentences, where they sit on the page, and how exact the match is."""

import re
import unicodedata
from bisect import bisect_right
from dataclasses import dataclass

from rapidfuzz import fuzz

from papergraph import BBox, DocModel, PaperGraph, Sentence, SourceSpan

_SUBS = str.maketrans(
    {"\u2010": "-", "\u2011": "-", "\u2013": "-", "\u2014": "-", "\u2212": "-"}
    | {"\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"'}
)
_WS = re.compile(r"\s+")
_SPACE_BEFORE_PUNCT = re.compile(r"\s+([,.;:!?)\]])")
FUZZY_FLOOR = 0.85


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFKC", text).translate(_SUBS).lower()
    return _SPACE_BEFORE_PUNCT.sub(r"\1", _WS.sub(" ", text)).strip()


@dataclass(frozen=True)
class Anchor:
    sentence_ids: list[str]
    bboxes: list[BBox]
    page: int
    section: str | None
    score: float
    """1.0 when the normalized quote is a substring of the document."""

    text: str
    """The document's own text for the matched sentences, for copying quotes by code."""


class DocIndex:
    """One normalized string per page with offsets back to sentences, so lookups are a substring search."""

    def __init__(self, doc: DocModel) -> None:
        self.doc = doc
        self._pages: dict[int, tuple[str, list[int], list[Sentence]]] = {}
        by_page: dict[int, list[Sentence]] = {}
        for s in doc.sentences:
            by_page.setdefault(s.page, []).append(s)
        for page, sents in by_page.items():
            starts, parts, at = [], [], 0
            for s in sents:
                starts.append(at)
                n = normalize(s.text)
                parts.append(n)
                at += len(n) + 1
            self._pages[page] = (" ".join(parts), starts, sents)

    def _covering(self, page: int, start: int, end: int) -> list[Sentence]:
        _, starts, sents = self._pages[page]
        first = max(0, bisect_right(starts, start) - 1)
        last = max(first, bisect_right(starts, max(start, end - 1)) - 1)
        return sents[first : last + 1]

    def _search(self, q: str, pages: list[int]) -> tuple[int, int, int, float] | None:
        for page in pages:
            text = self._pages[page][0]
            at = text.find(q)
            if at >= 0:
                return page, at, at + len(q), 1.0
        best: tuple[int, int, int, float] | None = None
        for page in pages:
            text = self._pages[page][0]
            if len(q) > len(text) + 20:
                continue
            m = fuzz.partial_ratio_alignment(q, text, score_cutoff=FUZZY_FLOOR * 100)
            if m and (best is None or m.score / 100 > best[3]):
                best = (page, m.dest_start, m.dest_end, m.score / 100)
        return best

    def find(self, quote: str, page_hint: int | None = None) -> Anchor | None:
        q = normalize(quote).strip(" .")
        if len(q) < 8 or not self._pages:
            return None
        all_pages = sorted(self._pages)
        near = [p for p in (page_hint, *(page_hint + d for d in (-1, 1))) if p in self._pages] if page_hint else []
        hit = self._search(q, near) if near else None
        if hit is None or hit[3] < 1.0:
            wider = self._search(q, [p for p in all_pages if p not in near])
            if wider and (hit is None or wider[3] > hit[3]):
                hit = wider
        if hit is None:
            return None
        page, start, end, score = hit
        sents = self._covering(page, start, end)
        return Anchor(
            sentence_ids=[s.id for s in sents],
            bboxes=[b for s in sents for b in s.bboxes],
            page=page,
            section=sents[0].section if sents else None,
            score=round(score, 3),
            text=" ".join(s.text for s in sents),
        )


def anchor_span(index: DocIndex, span: SourceSpan) -> float | None:
    """Fills sentence ids, boxes, page and section from the document; returns the match score."""
    hit = index.find(span.quote, span.page)
    if hit is None:
        return None
    span.sentence_ids = hit.sentence_ids
    span.bboxes = hit.bboxes
    span.page = hit.page
    span.section = span.section or hit.section
    return hit.score


def anchor_graph(graph: PaperGraph, doc: DocModel) -> PaperGraph:
    """Places every quote of a graph on the page. Spans that cannot be found keep no boxes."""
    index = DocIndex(doc)
    out = graph.model_copy(deep=True)
    for node in out.nodes:
        scores = [anchor_span(index, s) for s in node.spans]
        for m in node.metrics:
            if m.span:
                anchor_span(index, m.span)
        found = [s for s in scores if s is not None]
        if node.spans and node.verification.quote_match is None:
            node.verification.quote_match = min(found) if len(found) == len(scores) else 0.0
    for edge in out.edges:
        for s in edge.spans:
            anchor_span(index, s)
    if doc.pages and out.paper.page_count is None:
        out.paper.page_count = len(doc.pages)
    return out

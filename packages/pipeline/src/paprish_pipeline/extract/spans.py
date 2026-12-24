import re
from dataclasses import dataclass, field

from papergraph import DocModel, Sentence, SourceSpan

SENTENCE_ID = re.compile(r"\[?\s*s0*(\d+)\s*\]?", re.IGNORECASE)


def sentence_id(raw: str) -> str:
    """Writes a model's sentence id as the document does: "[s42]" and "S0042" become "s0042"."""
    m = SENTENCE_ID.fullmatch(raw.strip())
    return f"s{int(m.group(1)):04d}" if m else raw.strip()


_ONE = r"(?:\d+:)?s\d{4}"
_GROUP = re.compile(rf"\[\s*{_ONE}(?:\s*[,;\u2013\u2014-]\s*{_ONE})*\s*\]", re.IGNORECASE)
RANGE_MOST = 10


def single_markers(text: str) -> str:
    """Writes "[s0042, s0044-s0046]" as a marker for each sentence, and "[3:s0042, s0043]" with its paper on each."""

    def split(m: re.Match[str]) -> str:
        paper = ""
        out: list[str] = []
        for item in re.split(r"[,;]", m[0].strip("[]").lower()):
            ends: list[tuple[str, int]] = []
            for end in re.split(r"[\u2013\u2014-]", item):
                number, colon, sid = end.strip().rpartition(":")
                paper = number + colon or paper
                ends.append((paper, int(sid[1:])))
            (first, start), (last, stop) = ends[0], ends[-1]
            if first == last and start < stop < start + RANGE_MOST:
                ends = [(first, n) for n in range(start, stop + 1)]
            out += [f"[{p}s{n:04d}]" for p, n in ends]
        return "".join(out)

    return _GROUP.sub(split, text)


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
            sid = sentence_id(sid)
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

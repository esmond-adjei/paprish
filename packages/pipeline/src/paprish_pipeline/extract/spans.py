import re
from dataclasses import dataclass, field

from papergraph import DocModel, Sentence, SourceSpan

SENTENCE_ID = re.compile(r"\[?\s*s0*(\d+)\s*\]?", re.IGNORECASE)


def sentence_id(raw: str) -> str:
    """Writes a model's sentence id as the document does: "[s42]" and "S0042" become "s0042"."""
    m = SENTENCE_ID.fullmatch(raw.strip())
    return f"s{int(m.group(1)):04d}" if m else raw.strip()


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

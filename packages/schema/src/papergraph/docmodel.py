"""The parsed document: every sentence of the paper with a stable id, its section and where it sits on the page.

Quotes in a PaperGraph are copied from these sentences by code, and the reader draws highlights from their boxes.
"""

from __future__ import annotations

from typing import Literal

from pydantic import Field

from papergraph.schema import BBox, Strict


class PageInfo(Strict):
    n: int = Field(ge=1)
    width: float
    height: float


class Sentence(Strict):
    id: str = Field(description="Stable within one parse, e.g. 's0042'")
    text: str
    page: int = Field(ge=1)
    section: str | None = Field(default=None, description="Heading title, or 'Abstract'")
    section_id: str | None = None
    bboxes: list[BBox] = Field(default_factory=list)
    bib_ids: list[str] = Field(default_factory=list, description="References this sentence cites")


class Section(Strict):
    id: str
    title: str
    n: str | None = Field(default=None, description="Numbering as printed, e.g. '3.2.1'")
    level: int = Field(default=1, ge=1)
    page: int = Field(ge=1)
    y: float = 0
    sentence_ids: list[str] = Field(default_factory=list)


class BibEntry(Strict):
    id: str = Field(description="GROBID id, e.g. 'b12'")
    label: str | None = Field(default=None, description="How the paper cites it, e.g. '[13]'")
    title: str | None = None
    authors: list[str] = Field(default_factory=list)
    year: int | None = None
    venue: str | None = None
    doi: str | None = None
    arxiv_id: str | None = None
    raw: str | None = Field(default=None, description="The reference as printed, when the parser keeps it")
    bboxes: list[BBox] = Field(default_factory=list)


class Citation(Strict):
    bib_id: str | None = Field(description="None when the marker could not be matched to a reference")
    text: str = Field(description="The marker as printed, e.g. '[13]'")
    sentence_id: str | None = None
    bboxes: list[BBox] = Field(default_factory=list)


class FigureInfo(Strict):
    id: str
    label: str = Field(description="e.g. 'Figure 1', 'Table 2'")
    kind: Literal["figure", "table"] = "figure"
    caption: str | None = None
    page: int = Field(ge=1)
    bboxes: list[BBox] = Field(default_factory=list)


class DocModel(Strict):
    parser: Literal["grobid", "pdfium"]
    title: str | None = None
    authors: list[str] = Field(default_factory=list)
    pages: list[PageInfo]
    sections: list[Section] = Field(default_factory=list)
    sentences: list[Sentence]
    bibliography: list[BibEntry] = Field(default_factory=list)
    citations: list[Citation] = Field(default_factory=list)
    figures: list[FigureInfo] = Field(default_factory=list)

    def sentence(self, sid: str) -> Sentence | None:
        return next((s for s in self.sentences if s.id == sid), None)

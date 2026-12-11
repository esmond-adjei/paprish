"""Records the API serves about the library, processing jobs and the reader's own highlights and notes."""

from __future__ import annotations

from datetime import datetime
from enum import StrEnum
from typing import Literal

from pydantic import Field

from papergraph.schema import BBox, Strict


class PaperStatus(StrEnum):
    FETCHING = "fetching"
    PARSING = "parsing"
    EXTRACTING = "extracting"
    VERIFYING = "verifying"
    READY = "ready"
    FAILED = "failed"


class JobEvent(Strict):
    stage: str
    percent: float = Field(ge=0, le=100)
    message: str = ""
    status: Literal["running", "done", "failed"] = "running"


class PaperRecord(Strict):
    id: str
    title: str
    authors: list[str] = Field(default_factory=list)
    year: int | None = None
    venue: str | None = None
    arxiv_id: str | None = None
    source: Literal["upload", "arxiv", "sample"]
    status: PaperStatus
    error: str | None = None
    page_count: int | None = None
    has_pdf: bool = False
    has_document: bool = False
    graph_version: int | None = Field(default=None, description="Newest stored graph, None until one exists")
    job_id: str | None = Field(default=None, description="The running job, if any")
    progress: JobEvent | None = None
    created_at: datetime
    updated_at: datetime


class PaperCreated(Strict):
    paper: PaperRecord
    job_id: str | None = Field(description="None when the paper was already in the library")


class ArxivRequest(Strict):
    url: str = Field(min_length=4, description="An arXiv id or any arxiv.org link: abs, pdf or html")


HighlightColor = Literal["yellow", "red", "green", "blue", "purple", "orange", "gray"]


class AnnotationIn(Strict):
    kind: Literal["highlight", "note"] = "highlight"
    page: int = Field(ge=1)
    bboxes: list[BBox] = Field(default_factory=list)
    quote: str | None = Field(default=None, description="The highlighted text")
    color: HighlightColor = "yellow"
    comment: str = ""
    node_id: str | None = Field(default=None, description="A map topic this note is attached to")


class Annotation(AnnotationIn):
    id: str
    paper_id: str
    created_at: datetime
    updated_at: datetime


class AnnotationPatch(Strict):
    color: HighlightColor | None = None
    comment: str | None = None
    node_id: str | None = None


class LibraryContract(Strict):
    """Bundles the API records into one JSON Schema for TypeScript generation; never sent on the wire."""

    paper: PaperRecord
    created: PaperCreated
    event: JobEvent
    arxiv: ArxivRequest
    annotation: Annotation
    annotation_in: AnnotationIn
    annotation_patch: AnnotationPatch

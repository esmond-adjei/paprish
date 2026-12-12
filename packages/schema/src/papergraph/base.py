"""Shared building blocks of every record: strict models and page rectangles."""

from pydantic import BaseModel, ConfigDict, Field


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class BBox(Strict):
    """A rectangle on one PDF page, in PDF points, origin top left."""

    page: int = Field(ge=1)
    x0: float
    y0: float
    x1: float
    y1: float

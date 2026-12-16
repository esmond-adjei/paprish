"""Pages of a paper's PDF drawn as pictures, kept beside it."""

import asyncio
from pathlib import Path

from fastapi import HTTPException, status
from fastapi.responses import FileResponse

from papergraph import BBox, PaperRecord
from paprish_api.stores import Stores
from paprish_pipeline.parse.pdf import PdfError, page_png

# Twice a gallery card's width, for sharp previews on dense screens.
THUMB_WIDTH = 480
PAGE_WIDTH = 900


def _draw(pdf: Path, kept: Path, page: int, width: int, box: BBox | None) -> None:
    """Draws a page, or the part in `box`, to a PNG once, again only when the PDF changes."""
    if kept.exists() and kept.stat().st_mtime >= pdf.stat().st_mtime:
        return
    png = page_png(pdf.read_bytes(), width, page, box)
    kept.parent.mkdir(exist_ok=True)
    part = kept.with_suffix(".part")
    part.write_bytes(png)
    part.replace(kept)


async def drawn(pdf: Path, kept: Path, page: int, width: int, box: BBox | None = None) -> FileResponse:
    try:
        await asyncio.to_thread(_draw, pdf, kept, page, width, box)
    except PdfError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    return FileResponse(kept, media_type="image/png", headers={"Cache-Control": "private, max-age=3600"})


def pdf_or_404(db: Stores, paper: PaperRecord) -> Path:
    pdf = db.papers.pdf_path(paper.id)
    if not pdf.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This paper's PDF isn't downloaded yet")
    return pdf

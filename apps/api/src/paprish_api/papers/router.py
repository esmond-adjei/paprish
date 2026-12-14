"""Adding, reading, renaming and removing papers, and following their jobs."""

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, File, HTTPException, UploadFile, status
from fastapi import Path as FastPath
from fastapi.responses import FileResponse
from fastapi.sse import EventSourceResponse

from papergraph import ArxivRequest, DocModel, Glossary, JobEvent, PaperCreated, PaperPatch, PaperRecord
from paprish_api.deps import Db, Existing, Lib, paper_or_404
from paprish_api.folders.paths import clean
from paprish_llm import LLMError
from paprish_pipeline.parse.pdf import PdfError, page_png
from paprish_pipeline.sources.arxiv import ArxivError

router = APIRouter(tags=["papers"])

MAX_UPLOAD = 100 * 1024 * 1024
# Twice a gallery card's width, for sharp previews on dense screens.
THUMB_WIDTH = 480
PAGE_WIDTH = 900


@router.get("/papers")
async def list_papers(library: Lib, q: str | None = None) -> list[PaperRecord]:
    return await library.papers(q)


@router.post("/papers", status_code=status.HTTP_201_CREATED)
async def upload_paper(library: Lib, file: Annotated[UploadFile, File()]) -> PaperCreated:
    data = await file.read(MAX_UPLOAD + 1)
    if len(data) > MAX_UPLOAD:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "PDFs up to 100 MB are supported")
    try:
        return await library.add_upload(data, file.filename)
    except PdfError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc


@router.post("/papers/arxiv", status_code=status.HTTP_201_CREATED)
async def add_arxiv(library: Lib, body: ArxivRequest) -> PaperCreated:
    try:
        return await library.add_arxiv(body.url)
    except ArxivError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc


@router.get("/papers/{paper_id}")
async def get_paper(paper: Existing) -> PaperRecord:
    return paper


@router.patch("/papers/{paper_id}")
async def patch_paper(library: Lib, db: Db, paper: Existing, body: PaperPatch) -> PaperRecord:
    """Renames the paper or moves it between folders."""
    if body.title is not None:
        await db.papers.update(paper.id, title=body.title.strip() or "Untitled paper")
    if body.collections is not None:
        await db.papers.update(paper.id, collections=list(dict.fromkeys(clean(c) for c in body.collections)))
    return await paper_or_404(library, paper.id)


@router.delete("/papers/{paper_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_paper(library: Lib, paper: Existing) -> None:
    """Stops the paper's job first when one is running."""
    await library.delete(paper.id)


@router.post("/papers/{paper_id}/cancel")
async def cancel_paper(library: Lib, paper: Existing) -> PaperRecord:
    await library.cancel(paper.id)
    return await paper_or_404(library, paper.id)


@router.post("/papers/{paper_id}/retry")
async def retry_paper(library: Lib, paper: Existing) -> PaperCreated:
    job_id = library.retry(paper)
    return PaperCreated(paper=await paper_or_404(library, paper.id), job_id=job_id)


@router.get("/papers/{paper_id}/pdf", response_class=FileResponse)
async def get_pdf(db: Db, paper: Existing) -> FileResponse:
    path = db.papers.pdf_path(paper.id)
    if not path.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "The PDF is not downloaded yet")
    return FileResponse(path, media_type="application/pdf", headers={"Cache-Control": "private, max-age=3600"})


def _draw(pdf: Path, kept: Path, page: int, width: int) -> None:
    """Draws a page to a PNG once, again only when the PDF changes."""
    if kept.exists() and kept.stat().st_mtime >= pdf.stat().st_mtime:
        return
    png = page_png(pdf.read_bytes(), width, page)
    kept.parent.mkdir(exist_ok=True)
    part = kept.with_suffix(".part")
    part.write_bytes(png)
    part.replace(kept)


async def _drawn(pdf: Path, kept: Path, page: int, width: int) -> FileResponse:
    try:
        await asyncio.to_thread(_draw, pdf, kept, page, width)
    except PdfError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    return FileResponse(kept, media_type="image/png", headers={"Cache-Control": "private, max-age=3600"})


def _pdf(db: Db, paper: PaperRecord) -> Path:
    pdf = db.papers.pdf_path(paper.id)
    if not pdf.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "The PDF is not downloaded yet")
    return pdf


@router.get("/papers/{paper_id}/thumbnail", response_class=FileResponse)
async def get_thumbnail(db: Db, paper: Existing) -> FileResponse:
    """The first page, small, for the gallery."""
    pdf = _pdf(db, paper)
    return await _drawn(pdf, pdf.with_name("thumbnail.png"), 0, THUMB_WIDTH)


@router.get("/papers/{paper_id}/pages/{page}", response_class=FileResponse)
async def get_page(db: Db, paper: Existing, page: Annotated[int, FastPath(ge=1)]) -> FileResponse:
    """One page, counted from 1, sharp enough for the details pane's preview."""
    pdf = _pdf(db, paper)
    return await _drawn(pdf, pdf.parent / "pages" / f"{page}.png", page - 1, PAGE_WIDTH)


@router.get("/papers/{paper_id}/document")
async def get_document(db: Db, paper: Existing) -> DocModel:
    doc = await db.papers.document(paper.id)
    if doc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "The paper is not parsed yet")
    return doc


@router.get("/papers/{paper_id}/terms")
async def get_terms(db: Db, paper: Existing) -> Glossary | None:
    """Null until the terms have been looked for."""
    return await db.papers.glossary(paper.id)


@router.post("/papers/{paper_id}/terms")
async def find_terms(library: Lib, paper: Existing) -> Glossary:
    if not paper.has_document:
        raise HTTPException(status.HTTP_409_CONFLICT, "The paper is not read yet. Try again in a moment.")
    try:
        return await library.find_terms(paper.id)
    except LLMError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"The model could not find the terms: {exc}") from exc


@router.get("/papers/{paper_id}/events", response_class=EventSourceResponse)
async def paper_events(library: Lib, paper: Existing) -> AsyncIterator[JobEvent]:
    """Progress of the paper's running job; ends with a done or failed event, or at once when idle."""
    if paper.job_id is None:
        state = "failed" if paper.status == "failed" else "done"
        yield JobEvent(stage=paper.status, percent=100, message=paper.error or "", status=state)
        return
    async for event in library.jobs.events(paper.job_id):
        yield JobEvent(stage=event.stage, percent=event.percent, message=event.message)
    final = await paper_or_404(library, paper.id)
    failed = final.status == "failed"
    yield JobEvent(stage=final.status, percent=100, message=final.error or "", status="failed" if failed else "done")

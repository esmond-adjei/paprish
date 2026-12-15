"""Deleted papers, until they are restored or deleted for good."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import FileResponse

from papergraph import PaperRecord
from paprish_api.deps import Db, Lib
from paprish_api.papers.previews import THUMB_WIDTH, drawn, pdf_or_404

router = APIRouter(prefix="/trash", tags=["trash"])


async def _trashed(db: Db, paper_id: str) -> PaperRecord:
    paper = await db.papers.get(paper_id, trashed=True)
    if paper is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This paper is not in the trash")
    return paper


Trashed = Annotated[PaperRecord, Depends(_trashed)]


@router.get("")
async def list_trash(db: Db) -> list[PaperRecord]:
    return await db.papers.trashed()


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
async def empty_trash(library: Lib, db: Db) -> None:
    for paper in await db.papers.trashed():
        await library.purge(paper.id)


@router.post("/{paper_id}/restore")
async def restore_paper(library: Lib, paper: Trashed) -> PaperRecord:
    return await library.restore(paper.id)


@router.delete("/{paper_id}", status_code=status.HTTP_204_NO_CONTENT)
async def purge_paper(library: Lib, paper: Trashed) -> None:
    await library.purge(paper.id)


@router.get("/{paper_id}/thumbnail", response_class=FileResponse)
async def trashed_thumbnail(db: Db, paper: Trashed) -> FileResponse:
    pdf = pdf_or_404(db, paper)
    return await drawn(pdf, pdf.with_name("thumbnail.png"), 0, THUMB_WIDTH)

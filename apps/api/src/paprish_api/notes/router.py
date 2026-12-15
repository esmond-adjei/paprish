"""The reader's notebook for each paper."""

import hashlib
import re
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, File, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import FileResponse

from papergraph import Note, NoteHit, NotePicture, NoteSave
from paprish_api.deps import Db, Existing, Lib
from paprish_api.notes import search
from paprish_api.notes.store import ConflictError

router = APIRouter(tags=["notes"])

MAX_PICTURE = 10 * 1024 * 1024
# Known by their first bytes, never by the name or type the browser sends.
SIGNATURES = {b"\x89PNG\r\n\x1a\n": "png", b"\xff\xd8\xff": "jpg", b"GIF87a": "gif", b"GIF89a": "gif"}
PICTURE_NAME = re.compile(r"^[0-9a-f]{16}\.(png|jpg|gif|webp)$")
MEDIA = {"png": "image/png", "jpg": "image/jpeg", "gif": "image/gif", "webp": "image/webp"}


def _kind(data: bytes) -> str | None:
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return next((k for sig, k in SIGNATURES.items() if data.startswith(sig)), None)


def _pictures(db: Db, paper_id: str) -> Path:
    """Beside the paper's PDF, so they go when the paper is deleted."""
    return db.papers.pdf_path(paper_id).with_name("notes")


@router.get("/notes")
async def list_notebooks(db: Db) -> list[Note]:
    return await db.notes.all_papers()


@router.get("/notes/search")
async def search_notes(request: Request, library: Lib, q: str = Query(min_length=1, max_length=500)) -> list[NoteHit]:
    state = request.app.state
    if not hasattr(state, "note_vectors"):
        state.note_vectors = search.Vectors()
    notes, annotations = await library.stores.notes.all_papers(), await library.stores.annotations.all()
    return await search.search(q, notes, annotations, library.selector, state.note_vectors)


@router.post("/papers/{paper_id}/notebook/pictures", status_code=status.HTTP_201_CREATED)
async def add_picture(db: Db, paper: Existing, file: Annotated[UploadFile, File()]) -> NotePicture:
    data = await file.read(MAX_PICTURE + 1)
    if len(data) > MAX_PICTURE:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "Pictures can be up to 10 MB")
    kind = _kind(data)
    if kind is None:
        raise HTTPException(
            status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, "Only PNG, JPEG, GIF and WebP pictures can go in notes"
        )
    name = f"{hashlib.sha256(data).hexdigest()[:16]}.{kind}"
    folder = _pictures(db, paper.id)
    folder.mkdir(parents=True, exist_ok=True)
    (folder / name).write_bytes(data)
    return NotePicture(src=f"/papers/{paper.id}/notebook/pictures/{name}")


@router.get("/papers/{paper_id}/notebook/pictures/{name}", response_class=FileResponse)
async def get_picture(db: Db, paper: Existing, name: str) -> FileResponse:
    path = _pictures(db, paper.id) / name
    if not PICTURE_NAME.match(name) or not path.is_file():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such picture")
    media = MEDIA[name.rsplit(".", 1)[1]]
    return FileResponse(path, media_type=media, headers={"Cache-Control": "private, max-age=31536000, immutable"})


@router.get("/papers/{paper_id}/notebook")
async def get_notebook(db: Db, paper: Existing) -> Note | None:
    return await db.notes.for_paper(paper.id)


@router.put("/papers/{paper_id}/notebook")
async def save_notebook(db: Db, paper: Existing, body: NoteSave) -> Note:
    try:
        return await db.notes.save_for_paper(paper.id, body)
    except ConflictError:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "These notes were changed in another window; showing that version."
        ) from None


@router.delete("/papers/{paper_id}/notebook", status_code=status.HTTP_204_NO_CONTENT)
async def delete_notebook(db: Db, paper: Existing) -> None:
    if not await db.notes.delete_for_paper(paper.id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This paper has no notes")

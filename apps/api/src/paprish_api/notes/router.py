"""The reader's notebook for each paper."""

from fastapi import APIRouter, HTTPException, Query, Request, status

from papergraph import Note, NoteHit, NoteSave
from paprish_api.deps import Db, Existing, Lib
from paprish_api.notes import search
from paprish_api.notes.store import ConflictError

router = APIRouter(tags=["notes"])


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

"""Finding copies of the same paper, and merging them or telling them apart."""

from fastapi import APIRouter, HTTPException, status

from papergraph import DuplicateCopy, DuplicateGroup, MergeRequest, NotDuplicates, PaperRecord
from paprish_api.deps import Db, Lib, paper_or_404
from paprish_api.papers.duplicates import find_groups, ranked

router = APIRouter(prefix="/duplicates", tags=["duplicates"])


@router.get("")
async def list_duplicates(library: Lib, db: Db) -> list[DuplicateGroup]:
    groups = find_groups(await library.papers(), await db.duplicates.apart())
    rows = await db.duplicates.made_in([p.id for papers, _ in groups for p in papers])
    made = {r["id"]: {k: v for k, v in r.items() if k != "id"} for r in rows}
    return [ranked([DuplicateCopy(paper=p, **made.get(p.id, {})) for p in papers], why) for papers, why in groups]


@router.post("/merge")
async def merge_duplicates(library: Lib, body: MergeRequest) -> PaperRecord:
    """The kept paper gets the others' highlights, notes, chats, tags and folders; they go to the trash."""
    others = list(dict.fromkeys(body.others))
    if body.keep in others:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "A paper cannot be merged into itself")
    for paper_id in (body.keep, *others):
        await paper_or_404(library, paper_id)
    return await library.merge(body.keep, others)


@router.post("/apart", status_code=status.HTTP_204_NO_CONTENT)
async def set_apart(library: Lib, db: Db, body: NotDuplicates) -> None:
    for paper_id in body.papers:
        await paper_or_404(library, paper_id)
    await db.duplicates.set_apart(body.papers, body.apart)

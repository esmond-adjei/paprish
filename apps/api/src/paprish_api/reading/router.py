"""How long each paper has been read, page by page."""

from datetime import date

from fastapi import APIRouter, status

from papergraph import PaperReading, ReadingBeat, ReadingDay
from paprish_api.deps import Db, Existing

router = APIRouter(tags=["reading"])


@router.get("/reading/days")
async def reading_days(db: Db, since: date) -> list[ReadingDay]:
    return await db.reading.days(since)


@router.get("/papers/{paper_id}/reading")
async def paper_reading(db: Db, paper: Existing, today: date) -> PaperReading:
    return await db.reading.for_paper(paper.id, today)


@router.post("/papers/{paper_id}/reading", status_code=status.HTTP_204_NO_CONTENT)
async def add_reading(db: Db, paper: Existing, body: ReadingBeat) -> None:
    await db.reading.add(paper.id, body)

from datetime import date

from sqlalchemy import func, literal, select

from papergraph import PaperReading, ReadingBeat, ReadingDay
from paprish_api.db import Database
from paprish_api.tables import papers, reading_time


class ReadingStore:
    def __init__(self, db: Database) -> None:
        self.db = db

    async def add(self, paper_id: str, beat: ReadingBeat) -> None:
        stmt = self.db.insert(reading_time)
        stmt = stmt.on_conflict_do_update(
            index_elements=["paper_id", "day", "page"], set_={"seconds": reading_time.c.seconds + stmt.excluded.seconds}
        )
        rows = [{"paper_id": paper_id, "day": beat.day, "page": p, "seconds": s} for p, s in beat.pages.items()]
        await self.db.run(stmt, rows)

    async def for_paper(self, paper_id: str, today: date) -> PaperReading:
        """Counts the time spent in copies merged into it, which stays theirs so they can be taken apart again."""
        copies = select(literal(paper_id).label("id")).cte("copies", recursive=True)
        copies = copies.union(select(papers.c.id).join(copies, papers.c.merged_into == copies.c.id))
        r = reading_time.c
        rows = await self.db.all(
            select(
                r.page,
                func.sum(r.seconds).label("seconds"),
                func.coalesce(func.sum(r.seconds).filter(r.day == today), 0).label("today"),
            )
            .where(r.paper_id.in_(select(copies.c.id)))
            .group_by(r.page)
            .order_by(r.page)
        )
        return PaperReading(today=sum(x["today"] for x in rows), pages={x["page"]: x["seconds"] for x in rows})

    async def days(self, since: date) -> list[ReadingDay]:
        r = reading_time.c
        rows = await self.db.all(
            select(r.day, func.sum(r.seconds).label("seconds")).where(r.day >= since).group_by(r.day).order_by(r.day)
        )
        return [ReadingDay.model_validate(dict(x)) for x in rows]

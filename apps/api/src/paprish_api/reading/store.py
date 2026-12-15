from datetime import date

from papergraph import PaperReading, ReadingBeat, ReadingDay
from paprish_api.db import Pool


class ReadingStore:
    def __init__(self, pool: Pool) -> None:
        self.pool = pool

    async def add(self, paper_id: str, beat: ReadingBeat) -> None:
        await self.pool.execute(
            """insert into reading_time (paper_id, day, page, seconds)
               select $1, $2, * from unnest($3::int[], $4::int[])
               on conflict (paper_id, day, page) do update set seconds = reading_time.seconds + excluded.seconds""",
            paper_id,
            beat.day,
            list(beat.pages),
            list(beat.pages.values()),
        )

    async def for_paper(self, paper_id: str, today: date) -> PaperReading:
        """Counts the time spent in copies merged into it, which stays theirs so they can be taken apart again."""
        rows = await self.pool.fetch(
            """with recursive copies as (
                 select $1::text as id
                 union select p.id from papers p join copies c on p.merged_into = c.id
               )
               select page, sum(seconds)::int as seconds,
                      coalesce(sum(seconds) filter (where day = $2), 0)::int as today
               from reading_time where paper_id in (select id from copies) group by page order by page""",
            paper_id,
            today,
        )
        return PaperReading(today=sum(r["today"] for r in rows), pages={r["page"]: r["seconds"] for r in rows})

    async def days(self, since: date) -> list[ReadingDay]:
        rows = await self.pool.fetch(
            "select day, sum(seconds)::int as seconds from reading_time where day >= $1 group by day order by day",
            since,
        )
        return [ReadingDay.model_validate(dict(r)) for r in rows]

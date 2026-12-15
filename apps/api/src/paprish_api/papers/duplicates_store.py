from itertools import combinations

import asyncpg

from paprish_api.db import Pool


class DuplicateStore:
    def __init__(self, pool: Pool) -> None:
        self.pool = pool

    async def apart(self) -> set[tuple[str, str]]:
        return {(r["a"], r["b"]) for r in await self.pool.fetch("select a, b from not_duplicates")}

    async def set_apart(self, paper_ids: list[str], apart: bool) -> None:
        pairs = list(combinations(sorted(set(paper_ids)), 2))
        sql = (
            "insert into not_duplicates (a, b) values ($1, $2) on conflict do nothing"
            if apart
            else "delete from not_duplicates where a = $1 and b = $2"
        )
        await self.pool.executemany(sql, pairs)

    async def made_in(self, paper_ids: list[str]) -> list[asyncpg.Record]:
        """What the reader has made in each paper."""
        return await self.pool.fetch(
            """select p.id,
                      (select count(*) from annotations a where a.paper_id = p.id)::int as highlights,
                      (select count(*) from chats c where c.paper_id = p.id)::int as chats,
                      exists (select 1 from notes n where n.paper_id = p.id) as has_notes,
                      coalesce((select sum(seconds) from reading_time r where r.paper_id = p.id), 0)::int
                        as read_seconds
               from papers p where p.id = any($1)""",
            paper_ids,
        )

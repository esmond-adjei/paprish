from collections.abc import Sequence
from itertools import combinations

from sqlalchemy import RowMapping, bindparam, delete, exists, func, select

from paprish_api.db import Database
from paprish_api.tables import annotations, chats, not_duplicates, notes, papers, reading_time


class DuplicateStore:
    def __init__(self, db: Database) -> None:
        self.db = db

    async def apart(self) -> set[tuple[str, str]]:
        return {(r["a"], r["b"]) for r in await self.db.all(select(not_duplicates))}

    async def set_apart(self, paper_ids: list[str], apart: bool) -> None:
        pairs = [{"a": a, "b": b} for a, b in combinations(sorted(set(paper_ids)), 2)]
        n = not_duplicates.c
        stmt = (
            self.db.insert(not_duplicates).on_conflict_do_nothing()
            if apart
            else delete(not_duplicates).where(n.a == bindparam("a"), n.b == bindparam("b"))
        )
        await self.db.run(stmt, pairs)

    async def made_in(self, paper_ids: list[str]) -> Sequence[RowMapping]:
        """What the reader has made in each paper."""
        p = papers.c.id
        return await self.db.all(
            select(
                p,
                select(func.count()).where(annotations.c.paper_id == p).scalar_subquery().label("highlights"),
                select(func.count()).where(chats.c.paper_id == p).scalar_subquery().label("chats"),
                exists().where(notes.c.paper_id == p).label("has_notes"),
                select(func.coalesce(func.sum(reading_time.c.seconds), 0))
                .where(reading_time.c.paper_id == p)
                .scalar_subquery()
                .label("read_seconds"),
            ).where(p.in_(paper_ids))
        )

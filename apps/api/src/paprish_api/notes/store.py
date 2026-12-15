import asyncpg

from papergraph import Note, NoteSave
from paprish_api.db import Pool, new_id


class ConflictError(Exception):
    """The note was saved elsewhere since the version this save builds on."""


class NoteStore:
    def __init__(self, pool: Pool) -> None:
        self.pool = pool

    def _note(self, row: asyncpg.Record) -> Note:
        return Note.model_validate(dict(row))

    async def all_papers(self) -> list[Note]:
        rows = await self.pool.fetch(
            """select n.* from notes n join papers p on p.id = n.paper_id and p.deleted_at is null
               order by n.updated_at desc"""
        )
        return [self._note(r) for r in rows]

    async def for_paper(self, paper_id: str) -> Note | None:
        row = await self.pool.fetchrow("select * from notes where paper_id = $1", paper_id)
        return self._note(row) if row else None

    async def save_for_paper(self, paper_id: str, body: NoteSave) -> Note:
        if body.version == 0:
            row = await self.pool.fetchrow(
                """insert into notes (id, paper_id, title, doc, text) values ($1, $2, $3, $4, $5)
                   on conflict (paper_id) where paper_id is not null do nothing returning *""",
                new_id(),
                paper_id,
                body.title,
                body.doc,
                body.text,
            )
        else:
            row = await self.pool.fetchrow(
                """update notes set title = $3, doc = $4, text = $5, version = version + 1, updated_at = now()
                   where paper_id = $1 and version = $2 returning *""",
                paper_id,
                body.version,
                body.title,
                body.doc,
                body.text,
            )
        if row is None:
            raise ConflictError
        return self._note(row)

    async def delete_for_paper(self, paper_id: str) -> bool:
        result: str = await self.pool.execute("delete from notes where paper_id = $1", paper_id)
        return result.endswith(" 1")

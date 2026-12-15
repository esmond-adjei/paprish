import asyncpg

from papergraph import LibraryAnswer, LibraryThread
from paprish_api.db import Pool, new_id

TITLE = 200


class LibraryAnswerStore:
    """Conversations with the library assistant, which belong to no one paper."""

    def __init__(self, pool: Pool) -> None:
        self.pool = pool

    @staticmethod
    def _answer(row: asyncpg.Record) -> LibraryAnswer:
        return LibraryAnswer.model_validate(
            {
                **row["answer"],
                "id": row["id"],
                "thread_id": row["thread_id"],
                "question": row["question"],
                "created_at": row["created_at"],
            }
        )

    async def threads(self) -> list[LibraryThread]:
        rows = await self.pool.fetch("select * from library_threads order by updated_at desc")
        return [LibraryThread.model_validate(dict(r)) for r in rows]

    async def thread(self, thread_id: str) -> LibraryThread | None:
        row = await self.pool.fetchrow("select * from library_threads where id = $1", thread_id)
        return LibraryThread.model_validate(dict(row)) if row else None

    async def start(self, title: str) -> LibraryThread:
        row = await self.pool.fetchrow(
            "insert into library_threads (id, title) values ($1, $2) returning *",
            new_id(),
            " ".join(title.split())[:TITLE],
        )
        assert row is not None
        return LibraryThread.model_validate(dict(row))

    async def rename(self, thread_id: str, title: str) -> None:
        await self.pool.execute("update library_threads set title = $2 where id = $1", thread_id, title)

    async def drop(self, thread_id: str) -> bool:
        result: str = await self.pool.execute("delete from library_threads where id = $1", thread_id)
        return result.endswith(" 1")

    async def answers(self, thread_id: str) -> list[LibraryAnswer]:
        rows = await self.pool.fetch(
            "select * from library_answers where thread_id = $1 order by created_at", thread_id
        )
        return [self._answer(r) for r in rows]

    async def add(self, thread_id: str, question: str, answer: LibraryAnswer) -> LibraryAnswer:
        body = answer.model_dump(mode="json", exclude={"id", "thread_id", "question", "created_at"})
        async with self.pool.acquire() as conn, conn.transaction():
            row = await conn.fetchrow(
                "insert into library_answers (id, thread_id, question, answer) values ($1, $2, $3, $4) returning *",
                new_id(),
                thread_id,
                question,
                body,
            )
            await conn.execute("update library_threads set updated_at = now() where id = $1", thread_id)
        assert row is not None
        return self._answer(row)

    async def get(self, answer_id: str) -> LibraryAnswer | None:
        row = await self.pool.fetchrow("select * from library_answers where id = $1", answer_id)
        return self._answer(row) if row else None

    async def put(self, answer: LibraryAnswer) -> None:
        body = answer.model_dump(mode="json", exclude={"id", "thread_id", "question", "created_at"})
        await self.pool.execute("update library_answers set answer = $2 where id = $1", answer.id, body)

    async def delete(self, answer_id: str) -> bool:
        result: str = await self.pool.execute("delete from library_answers where id = $1", answer_id)
        return result.endswith(" 1")

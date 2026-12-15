import asyncpg

from papergraph import LibraryAnswer
from paprish_api.db import Pool, new_id

KEPT = 50


class LibraryAnswerStore:
    """Answers across the whole library, which belong to no one paper."""

    def __init__(self, pool: Pool) -> None:
        self.pool = pool

    @staticmethod
    def _answer(row: asyncpg.Record) -> LibraryAnswer:
        return LibraryAnswer.model_validate(
            {**row["answer"], "id": row["id"], "question": row["question"], "created_at": row["created_at"]}
        )

    async def recent(self) -> list[LibraryAnswer]:
        """The latest answers, oldest first, as a conversation reads."""
        rows = await self.pool.fetch(
            "select * from (select * from library_answers order by created_at desc limit $1) r order by created_at",
            KEPT,
        )
        return [self._answer(r) for r in rows]

    async def add(self, question: str, answer: LibraryAnswer) -> LibraryAnswer:
        body = answer.model_dump(mode="json", exclude={"id", "question", "created_at"})
        row = await self.pool.fetchrow(
            "insert into library_answers (id, question, answer) values ($1, $2, $3) returning *",
            new_id(),
            question,
            body,
        )
        assert row is not None
        return self._answer(row)

    async def get(self, answer_id: str) -> LibraryAnswer | None:
        row = await self.pool.fetchrow("select * from library_answers where id = $1", answer_id)
        return self._answer(row) if row else None

    async def put(self, answer: LibraryAnswer) -> None:
        body = answer.model_dump(mode="json", exclude={"id", "question", "created_at"})
        await self.pool.execute("update library_answers set answer = $2 where id = $1", answer.id, body)

    async def delete(self, answer_id: str) -> bool:
        result: str = await self.pool.execute("delete from library_answers where id = $1", answer_id)
        return result.endswith(" 1")

    async def clear(self) -> None:
        await self.pool.execute("delete from library_answers")

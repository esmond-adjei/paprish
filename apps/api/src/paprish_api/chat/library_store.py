from sqlalchemy import RowMapping, delete, insert, select, update

from papergraph import LibraryAnswer, LibraryThread
from paprish_api.db import Database, new_id, utcnow
from paprish_api.tables import library_answers, library_threads

TITLE = 200
_a = library_answers.c
_t = library_threads.c


class LibraryAnswerStore:
    """Conversations with the library assistant, which belong to no one paper."""

    def __init__(self, db: Database) -> None:
        self.db = db

    @staticmethod
    def _answer(row: RowMapping) -> LibraryAnswer:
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
        rows = await self.db.all(select(library_threads).order_by(_t.updated_at.desc()))
        return [LibraryThread.model_validate(dict(r)) for r in rows]

    async def thread(self, thread_id: str) -> LibraryThread | None:
        row = await self.db.one(select(library_threads).where(_t.id == thread_id))
        return LibraryThread.model_validate(dict(row)) if row else None

    async def start(self, title: str) -> LibraryThread:
        row = await self.db.one(
            insert(library_threads)
            .values(id=new_id(), title=" ".join(title.split())[:TITLE])
            .returning(library_threads)
        )
        assert row is not None
        return LibraryThread.model_validate(dict(row))

    async def rename(self, thread_id: str, title: str) -> None:
        await self.db.run(update(library_threads).where(_t.id == thread_id).values(title=title))

    async def drop(self, thread_id: str) -> bool:
        return await self.db.run(delete(library_threads).where(_t.id == thread_id)) == 1

    async def answers(self, thread_id: str) -> list[LibraryAnswer]:
        rows = await self.db.all(select(library_answers).where(_a.thread_id == thread_id).order_by(_a.created_at))
        return [self._answer(r) for r in rows]

    async def add(self, thread_id: str, question: str, answer: LibraryAnswer) -> LibraryAnswer:
        body = answer.model_dump(mode="json", exclude={"id", "thread_id", "question", "created_at"})
        async with self.db.begin() as conn:
            added = await conn.execute(
                insert(library_answers)
                .values(id=new_id(), thread_id=thread_id, question=question, answer=body)
                .returning(library_answers)
            )
            row = added.mappings().one()
            await conn.execute(update(library_threads).where(_t.id == thread_id).values(updated_at=utcnow()))
        return self._answer(row)

    async def get(self, answer_id: str) -> LibraryAnswer | None:
        row = await self.db.one(select(library_answers).where(_a.id == answer_id))
        return self._answer(row) if row else None

    async def put(self, answer: LibraryAnswer) -> None:
        body = answer.model_dump(mode="json", exclude={"id", "thread_id", "question", "created_at"})
        await self.db.run(update(library_answers).where(_a.id == answer.id).values(answer=body))

    async def delete(self, answer_id: str) -> bool:
        return await self.db.run(delete(library_answers).where(_a.id == answer_id)) == 1

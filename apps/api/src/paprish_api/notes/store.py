from sqlalchemy import RowMapping, delete, select, update

from papergraph import Note, NoteSave
from paprish_api.db import Database, new_id, utcnow
from paprish_api.tables import notes, papers


class ConflictError(Exception):
    """The note was saved elsewhere since the version this save builds on."""


class NoteStore:
    def __init__(self, db: Database) -> None:
        self.db = db

    def _note(self, row: RowMapping) -> Note:
        return Note.model_validate(dict(row))

    async def all_papers(self) -> list[Note]:
        rows = await self.db.all(
            select(notes)
            .join(papers, (papers.c.id == notes.c.paper_id) & papers.c.deleted_at.is_(None))
            .order_by(notes.c.updated_at.desc())
        )
        return [self._note(r) for r in rows]

    async def for_paper(self, paper_id: str) -> Note | None:
        row = await self.db.one(select(notes).where(notes.c.paper_id == paper_id))
        return self._note(row) if row else None

    async def save_for_paper(self, paper_id: str, body: NoteSave) -> Note:
        if body.version == 0:
            stmt = self.db.insert(notes).values(
                id=new_id(), paper_id=paper_id, title=body.title, doc=body.doc, text=body.text
            )
            stmt = stmt.on_conflict_do_nothing(index_elements=["paper_id"], index_where=notes.c.paper_id.isnot(None))
        else:
            stmt = (
                update(notes)
                .where(notes.c.paper_id == paper_id, notes.c.version == body.version)
                .values(
                    title=body.title, doc=body.doc, text=body.text, version=notes.c.version + 1, updated_at=utcnow()
                )
            )
        row = await self.db.one(stmt.returning(notes))
        if row is None:
            raise ConflictError
        return self._note(row)

    async def delete_for_paper(self, paper_id: str) -> bool:
        return await self.db.run(delete(notes).where(notes.c.paper_id == paper_id)) == 1

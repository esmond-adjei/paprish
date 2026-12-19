from sqlalchemy import RowMapping, delete, insert, select, update

from papergraph import Annotation, AnnotationIn, AnnotationPatch
from paprish_api.db import Database, new_id, utcnow
from paprish_api.tables import annotations, papers


class AnnotationStore:
    def __init__(self, db: Database) -> None:
        self.db = db

    def _annotation(self, row: RowMapping) -> Annotation:
        return Annotation.model_validate(dict(row))

    async def all(self) -> list[Annotation]:
        a = annotations.c
        rows = await self.db.all(
            select(annotations)
            .join(papers, (papers.c.id == a.paper_id) & papers.c.deleted_at.is_(None))
            .order_by(a.paper_id, a.page, a.created_at)
        )
        return [self._annotation(r) for r in rows]

    async def for_paper(self, paper_id: str) -> list[Annotation]:
        a = annotations.c
        rows = await self.db.all(select(annotations).where(a.paper_id == paper_id).order_by(a.page, a.created_at))
        return [self._annotation(r) for r in rows]

    async def add(self, paper_id: str, data: AnnotationIn) -> Annotation:
        row = await self.db.one(
            insert(annotations)
            .values(
                id=new_id(),
                paper_id=paper_id,
                kind=data.kind,
                page=data.page,
                bboxes=[b.model_dump() for b in data.bboxes],
                quote=data.quote,
                color=data.color,
                comment=data.comment,
                node_id=data.node_id,
            )
            .returning(annotations)
        )
        assert row is not None
        return self._annotation(row)

    async def patch(self, paper_id: str, ann_id: str, patch: AnnotationPatch) -> Annotation | None:
        # Only node_id may be cleared with null; colour and comment are required columns.
        fields = {k: v for k, v in patch.model_dump(exclude_unset=True).items() if v is not None or k == "node_id"}
        mine = (annotations.c.id == ann_id) & (annotations.c.paper_id == paper_id)
        if not fields:
            row = await self.db.one(select(annotations).where(mine))
        else:
            row = await self.db.one(
                update(annotations).where(mine).values(**fields, updated_at=utcnow()).returning(annotations)
            )
        return self._annotation(row) if row else None

    async def delete(self, paper_id: str, ann_id: str) -> bool:
        done = await self.db.run(
            delete(annotations).where(annotations.c.id == ann_id, annotations.c.paper_id == paper_id)
        )
        return done == 1

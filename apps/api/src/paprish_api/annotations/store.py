from datetime import UTC, datetime

import asyncpg

from papergraph import Annotation, AnnotationIn, AnnotationPatch
from paprish_api.db import Pool, new_id


class AnnotationStore:
    def __init__(self, pool: Pool) -> None:
        self.pool = pool

    def _annotation(self, row: asyncpg.Record) -> Annotation:
        return Annotation.model_validate(dict(row))

    async def all(self) -> list[Annotation]:
        rows = await self.pool.fetch(
            """select a.* from annotations a join papers p on p.id = a.paper_id and p.deleted_at is null
               order by a.paper_id, a.page, a.created_at"""
        )
        return [self._annotation(r) for r in rows]

    async def for_paper(self, paper_id: str) -> list[Annotation]:
        rows = await self.pool.fetch(
            "select * from annotations where paper_id = $1 order by page, created_at", paper_id
        )
        return [self._annotation(r) for r in rows]

    async def add(self, paper_id: str, data: AnnotationIn) -> Annotation:
        row = await self.pool.fetchrow(
            """insert into annotations (id, paper_id, kind, page, bboxes, quote, color, comment, node_id)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning *""",
            new_id(),
            paper_id,
            data.kind,
            data.page,
            [b.model_dump() for b in data.bboxes],
            data.quote,
            data.color,
            data.comment,
            data.node_id,
        )
        assert row is not None
        return self._annotation(row)

    async def patch(self, paper_id: str, ann_id: str, patch: AnnotationPatch) -> Annotation | None:
        # Only node_id may be cleared with null; colour and comment are required columns.
        fields = {k: v for k, v in patch.model_dump(exclude_unset=True).items() if v is not None or k == "node_id"}
        if not fields:
            row = await self.pool.fetchrow(
                "select * from annotations where id = $1 and paper_id = $2", ann_id, paper_id
            )
        else:
            sets = ", ".join(f"{k} = ${i + 3}" for i, k in enumerate(fields))
            row = await self.pool.fetchrow(
                f"update annotations set {sets}, updated_at = $2 where id = $1 and paper_id = ${len(fields) + 3} "
                "returning *",
                ann_id,
                datetime.now(UTC),
                *fields.values(),
                paper_id,
            )
        return self._annotation(row) if row else None

    async def delete(self, paper_id: str, ann_id: str) -> bool:
        result: str = await self.pool.execute(
            "delete from annotations where id = $1 and paper_id = $2", ann_id, paper_id
        )
        return result.endswith(" 1")

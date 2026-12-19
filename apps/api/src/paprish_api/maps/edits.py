from sqlalchemy import RowMapping, delete, select

from papergraph import MapEdit, MapEditIn
from paprish_api.db import Database, utcnow
from paprish_api.tables import map_edits


class EditStore:
    def __init__(self, db: Database) -> None:
        self.db = db

    @staticmethod
    def _edit(row: RowMapping) -> MapEdit:
        return MapEdit(**row["body"], paper_id=row["paper_id"], node_id=row["node_id"], updated_at=row["updated_at"])

    async def for_paper(self, paper_id: str) -> list[MapEdit]:
        rows = await self.db.all(
            select(map_edits).where(map_edits.c.paper_id == paper_id).order_by(map_edits.c.updated_at)
        )
        return [self._edit(r) for r in rows]

    async def put(self, paper_id: str, node_id: str, edit: MapEditIn) -> MapEdit:
        changed = {"body": edit.model_dump(mode="json"), "updated_at": utcnow()}
        stmt = self.db.insert(map_edits).values(paper_id=paper_id, node_id=node_id, **changed)
        row = await self.db.one(
            stmt.on_conflict_do_update(index_elements=["paper_id", "node_id"], set_=changed).returning(map_edits)
        )
        assert row is not None
        return self._edit(row)

    async def delete(self, paper_id: str, node_id: str) -> bool:
        done = await self.db.run(
            delete(map_edits).where(map_edits.c.paper_id == paper_id, map_edits.c.node_id == node_id)
        )
        return done == 1

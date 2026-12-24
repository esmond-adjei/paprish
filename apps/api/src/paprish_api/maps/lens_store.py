from sqlalchemy import select

from papergraph import Lens
from paprish_api.db import Database
from paprish_api.tables import lenses


class LensStore:
    def __init__(self, db: Database) -> None:
        self.db = db

    async def get(self, paper_id: str, version: int, kind: str) -> Lens | None:
        raw = await self.db.value(
            select(lenses.c.body).where(
                lenses.c.paper_id == paper_id, lenses.c.version == version, lenses.c.kind == kind
            )
        )
        return Lens.model_validate(raw) if raw else None

    async def save(self, paper_id: str, lens: Lens) -> None:
        body = lens.model_dump(mode="json")
        stmt = self.db.insert(lenses).values(paper_id=paper_id, version=lens.version, kind=lens.kind, body=body)
        await self.db.run(
            stmt.on_conflict_do_update(index_elements=["paper_id", "version", "kind"], set_={"body": body})
        )

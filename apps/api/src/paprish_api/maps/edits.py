from datetime import UTC, datetime

import asyncpg

from papergraph import MapEdit, MapEditIn
from paprish_api.db import Pool


class EditStore:
    def __init__(self, pool: Pool) -> None:
        self.pool = pool

    @staticmethod
    def _edit(row: asyncpg.Record) -> MapEdit:
        return MapEdit(**row["body"], paper_id=row["paper_id"], node_id=row["node_id"], updated_at=row["updated_at"])

    async def for_paper(self, paper_id: str) -> list[MapEdit]:
        rows = await self.pool.fetch("select * from map_edits where paper_id = $1 order by updated_at", paper_id)
        return [self._edit(r) for r in rows]

    async def put(self, paper_id: str, node_id: str, edit: MapEditIn) -> MapEdit:
        row = await self.pool.fetchrow(
            """insert into map_edits (paper_id, node_id, body, updated_at) values ($1, $2, $3, $4)
               on conflict (paper_id, node_id) do update set body = excluded.body, updated_at = excluded.updated_at
               returning *""",
            paper_id,
            node_id,
            edit.model_dump(mode="json"),
            datetime.now(UTC),
        )
        assert row is not None
        return self._edit(row)

    async def delete(self, paper_id: str, node_id: str) -> bool:
        result: str = await self.pool.execute(
            "delete from map_edits where paper_id = $1 and node_id = $2", paper_id, node_id
        )
        return result.endswith(" 1")

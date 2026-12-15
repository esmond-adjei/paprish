"""Map versions, newest last, and the per-view state the canvas saves."""

from typing import Any

from papergraph import MapVersion, PaperGraph
from paprish_api.db import Pool


class MapStore:
    def __init__(self, pool: Pool) -> None:
        self.pool = pool

    async def save(self, paper_id: str, graph: PaperGraph, model: str | None) -> int:
        async with self.pool.acquire() as conn, conn.transaction():
            # Locking the paper row serialises version numbers; Postgres rejects `for update` on an aggregate.
            await conn.execute("select 1 from papers where id = $1 for update", paper_id)
            version: int = await conn.fetchval(
                "select coalesce(max(version), 0) + 1 from graphs where paper_id = $1", paper_id
            )
            await conn.execute(
                "insert into graphs (paper_id, version, graph, model) values ($1, $2, $3, $4)",
                paper_id,
                version,
                graph.model_dump(mode="json", exclude_none=True),
                model,
            )
            await conn.execute("update papers set updated_at = now() where id = $1", paper_id)
        return version

    async def replace(self, paper_id: str, version: int, graph: PaperGraph, model: str | None) -> None:
        """Fills in a draft in place, so edits and wordings made on it stay with the map."""
        await self.pool.execute(
            "update graphs set graph = $3, model = $4 where paper_id = $1 and version = $2",
            paper_id,
            version,
            graph.model_dump(mode="json", exclude_none=True),
            model,
        )
        await self.pool.execute("update papers set updated_at = now() where id = $1", paper_id)

    async def get(self, paper_id: str, version: int | None = None) -> dict[str, Any] | None:
        if version is None:
            raw = await self.pool.fetchval(
                "select graph from graphs where paper_id = $1 order by version desc limit 1", paper_id
            )
        else:
            raw = await self.pool.fetchval(
                "select graph from graphs where paper_id = $1 and version = $2", paper_id, version
            )
        return raw  # type: ignore[no-any-return]

    async def versions(self, paper_id: str) -> list[MapVersion]:
        rows = await self.pool.fetch(
            "select version, model, created_at from graphs where paper_id = $1 order by version desc", paper_id
        )
        return [MapVersion.model_validate(dict(r)) for r in rows]

    async def view_state(self, paper_id: str, view: str) -> dict[str, Any] | None:
        raw = await self.pool.fetchval(
            "select state from view_states where paper_id = $1 and view = $2", paper_id, view
        )
        return raw  # type: ignore[no-any-return]

    async def put_view_state(self, paper_id: str, view: str, state: dict[str, Any]) -> None:
        await self.pool.execute(
            """insert into view_states (paper_id, view, state) values ($1, $2, $3)
               on conflict (paper_id, view) do update set state = excluded.state, updated_at = now()""",
            paper_id,
            view,
            state,
        )

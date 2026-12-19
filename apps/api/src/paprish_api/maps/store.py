"""Map versions, newest last, and the per-view state the canvas saves."""

from typing import Any

from sqlalchemy import Text, cast, func, insert, select, update

from papergraph import MapVersion, PaperGraph
from paprish_api.db import Database, utcnow
from paprish_api.tables import graphs, papers, view_states


class MapStore:
    def __init__(self, db: Database) -> None:
        self.db = db

    async def save(self, paper_id: str, graph: PaperGraph, model: str | None) -> int:
        async with self.db.begin() as conn:
            # Locking the paper row serialises version numbers; Postgres rejects `for update` on an aggregate.
            await conn.execute(select(papers.c.id).where(papers.c.id == paper_id).with_for_update())
            latest = select(func.coalesce(func.max(graphs.c.version), 0)).where(graphs.c.paper_id == paper_id)
            version: int = (await conn.execute(latest)).scalar_one() + 1
            await conn.execute(
                insert(graphs).values(
                    paper_id=paper_id,
                    version=version,
                    graph=graph.model_dump(mode="json", exclude_none=True),
                    model=model,
                )
            )
            await conn.execute(update(papers).where(papers.c.id == paper_id).values(updated_at=utcnow()))
        return version

    async def replace(self, paper_id: str, version: int, graph: PaperGraph, model: str | None) -> None:
        """Fills in a draft in place, so edits and wordings made on it stay with the map."""
        async with self.db.begin() as conn:
            await conn.execute(
                update(graphs)
                .where(graphs.c.paper_id == paper_id, graphs.c.version == version)
                .values(graph=graph.model_dump(mode="json", exclude_none=True), model=model)
            )
            await conn.execute(update(papers).where(papers.c.id == paper_id).values(updated_at=utcnow()))

    async def get(self, paper_id: str, version: int | None = None) -> dict[str, Any] | None:
        return await self.db.value(self._graph(graphs.c.graph, paper_id, version))  # type: ignore[no-any-return]

    async def get_json(self, paper_id: str, version: int | None = None) -> str | None:
        """The map as stored, for sending on without parsing it."""
        return await self.db.value(self._graph(cast(graphs.c.graph, Text), paper_id, version))  # type: ignore[no-any-return]

    @staticmethod
    def _graph(column: Any, paper_id: str, version: int | None) -> Any:
        query = select(column).where(graphs.c.paper_id == paper_id)
        if version is None:
            return query.order_by(graphs.c.version.desc()).limit(1)
        return query.where(graphs.c.version == version)

    async def versions(self, paper_id: str) -> list[MapVersion]:
        g = graphs.c
        rows = await self.db.all(
            select(g.version, g.model, g.created_at).where(g.paper_id == paper_id).order_by(g.version.desc())
        )
        return [MapVersion.model_validate(dict(r)) for r in rows]

    async def view_state(self, paper_id: str, view: str) -> dict[str, Any] | None:
        v = view_states.c
        return await self.db.value(select(v.state).where(v.paper_id == paper_id, v.view == view))  # type: ignore[no-any-return]

    async def put_view_state(self, paper_id: str, view: str, state: dict[str, Any]) -> None:
        changed = {"state": state, "updated_at": utcnow()}
        stmt = self.db.insert(view_states).values(paper_id=paper_id, view=view, **changed)
        await self.db.run(stmt.on_conflict_do_update(index_elements=["paper_id", "view"], set_=changed))

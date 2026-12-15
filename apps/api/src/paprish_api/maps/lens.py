from papergraph import Lens
from paprish_api.db import Pool


class LensStore:
    def __init__(self, pool: Pool) -> None:
        self.pool = pool

    async def get(self, paper_id: str, version: int, kind: str) -> Lens | None:
        raw = await self.pool.fetchval(
            "select body from lenses where paper_id = $1 and version = $2 and kind = $3", paper_id, version, kind
        )
        return Lens.model_validate(raw) if raw else None

    async def save(self, paper_id: str, lens: Lens) -> None:
        await self.pool.execute(
            """insert into lenses (paper_id, version, kind, body) values ($1, $2, $3, $4)
               on conflict (paper_id, version, kind) do update set body = excluded.body""",
            paper_id,
            lens.version,
            lens.kind,
            lens.model_dump(mode="json"),
        )

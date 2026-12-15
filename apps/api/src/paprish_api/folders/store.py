from paprish_api.db import Pool
from paprish_api.folders.paths import ancestors, moved_path, within


class FolderStore:
    def __init__(self, pool: Pool) -> None:
        self.pool = pool

    async def paths(self) -> list[str]:
        """Every folder: kept ones, ones papers sit in, and all their parents."""
        kept = [r["path"] for r in await self.pool.fetch("select path from folders")]
        used = await self.pool.fetch(
            "select distinct jsonb_array_elements_text(collections) as path from papers where deleted_at is null"
        )
        return sorted({a for p in [*kept, *(r["path"] for r in used)] for a in ancestors(p)})

    async def add(self, path: str) -> None:
        await self.pool.executemany(
            "insert into folders (path) values ($1) on conflict do nothing", [(a,) for a in ancestors(path)]
        )

    async def rename(self, path: str, to: str) -> None:
        async with self.pool.acquire() as conn, conn.transaction():
            for row in await conn.fetch("select id, collections from papers"):
                moved = [moved_path(c, path, to) for c in row["collections"]]
                if moved != row["collections"]:
                    await conn.execute(
                        "update papers set collections = $2 where id = $1", row["id"], list(dict.fromkeys(moved))
                    )
            kept = [r["path"] for r in await conn.fetch("select path from folders")]
            await conn.execute("delete from folders where path = $1 or path like $2", path, f"{path} / %")
            await conn.executemany(
                "insert into folders (path) values ($1) on conflict do nothing",
                [
                    (a,)
                    # A parent known only from its papers' paths would vanish with its last subfolder.
                    for p in [*ancestors(path)[:-1], *(moved_path(k, path, to) for k in kept if within(k, path))]
                    for a in ancestors(p)
                ],
            )

    async def delete(self, path: str) -> None:
        """Papers stay in the library; they only leave the folder and its subfolders."""
        async with self.pool.acquire() as conn, conn.transaction():
            for row in await conn.fetch("select id, collections from papers"):
                left = [c for c in row["collections"] if not within(c, path)]
                if left != row["collections"]:
                    await conn.execute("update papers set collections = $2 where id = $1", row["id"], left)
            await conn.execute("delete from folders where path = $1 or path like $2", path, f"{path} / %")

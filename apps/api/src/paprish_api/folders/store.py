from sqlalchemy import Delete, delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncConnection

from paprish_api.db import Database
from paprish_api.folders.paths import ancestors, moved_path, within
from paprish_api.tables import folders, papers


async def _keep(db: Database, conn: AsyncConnection, paths: list[str]) -> None:
    if paths:
        stmt = db.insert(folders).on_conflict_do_nothing()
        await conn.execute(stmt, [{"path": p} for p in dict.fromkeys(paths)])


class FolderStore:
    def __init__(self, db: Database) -> None:
        self.db = db

    async def paths(self) -> list[str]:
        """Every folder: kept ones, ones papers sit in, and all their parents."""
        kept = [r["path"] for r in await self.db.all(select(folders.c.path))]
        used = await self.db.all(select(papers.c.collections).where(papers.c.deleted_at.is_(None)))
        return sorted({a for p in [*kept, *(c for r in used for c in r["collections"])] for a in ancestors(p)})

    async def add(self, path: str) -> None:
        async with self.db.begin() as conn:
            await _keep(self.db, conn, ancestors(path))

    async def _move(self, conn: AsyncConnection, path: str, to: str | None) -> None:
        """Moves papers out of the folder and its subfolders: into `to`, or out of any with None."""
        for row in (await conn.execute(select(papers.c.id, papers.c.collections))).mappings():
            was = row["collections"]
            if to is None:
                now = [c for c in was if not within(c, path)]
            elif (moved := [moved_path(c, path, to) for c in was]) != was:
                now = list(dict.fromkeys(moved))
            else:
                continue
            if now != was:
                await conn.execute(update(papers).where(papers.c.id == row["id"]).values(collections=now))

    async def rename(self, path: str, to: str) -> None:
        async with self.db.begin() as conn:
            await self._move(conn, path, to)
            kept = [r["path"] for r in (await conn.execute(select(folders.c.path))).mappings()]
            await conn.execute(_subtree(path))
            await _keep(
                self.db,
                conn,
                [
                    a
                    # A parent known only from its papers' paths would vanish with its last subfolder.
                    for p in [*ancestors(path)[:-1], *(moved_path(k, path, to) for k in kept if within(k, path))]
                    for a in ancestors(p)
                ],
            )

    async def delete(self, path: str) -> None:
        """Papers stay in the library; they only leave the folder and its subfolders."""
        async with self.db.begin() as conn:
            await self._move(conn, path, None)
            await conn.execute(_subtree(path))


def _subtree(path: str) -> Delete:
    # Not LIKE: that ignores case on SQLite and reads `_` and `%` as wildcards.
    prefix = f"{path} / "
    return delete(folders).where(or_(folders.c.path == path, func.substr(folders.c.path, 1, len(prefix)) == prefix))

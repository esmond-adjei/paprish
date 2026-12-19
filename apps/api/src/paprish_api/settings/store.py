"""Choices made in the app's Settings, kept as text by key."""

from sqlalchemy import delete, select

from paprish_api.db import Database
from paprish_api.tables import settings


class SettingStore:
    def __init__(self, db: Database) -> None:
        self.db = db

    async def get(self, key: str) -> str | None:
        value: str | None = await self.db.value(select(settings.c.value).where(settings.c.key == key))
        return value

    async def put(self, key: str, value: str) -> None:
        stmt = self.db.insert(settings).values(key=key, value=value)
        await self.db.run(stmt.on_conflict_do_update(index_elements=["key"], set_={"value": value}))

    async def delete(self, key: str) -> None:
        await self.db.run(delete(settings).where(settings.c.key == key))

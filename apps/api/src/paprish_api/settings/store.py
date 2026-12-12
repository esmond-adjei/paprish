"""Choices made in the app's Settings, kept as text by key."""

from paprish_api.db import Pool


class SettingStore:
    def __init__(self, pool: Pool) -> None:
        self.pool = pool

    async def get(self, key: str) -> str | None:
        value: str | None = await self.pool.fetchval("select value from settings where key = $1", key)
        return value

    async def put(self, key: str, value: str) -> None:
        await self.pool.execute(
            "insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value",
            key,
            value,
        )

    async def delete(self, key: str) -> None:
        await self.pool.execute("delete from settings where key = $1", key)

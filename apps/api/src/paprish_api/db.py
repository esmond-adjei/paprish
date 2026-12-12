"""The Postgres pool; schema.sql runs on every connect, so the tables always exist."""

import json
from importlib.resources import files
from uuid import uuid4

import asyncpg

type Pool = asyncpg.Pool[asyncpg.Record]


async def _init_connection(conn: asyncpg.Connection[asyncpg.Record]) -> None:
    await conn.set_type_codec("jsonb", encoder=json.dumps, decoder=json.loads, schema="pg_catalog")


async def connect(url: str) -> Pool:
    pool = await asyncpg.create_pool(url, min_size=1, max_size=8, init=_init_connection)
    async with pool.acquire() as conn:
        await conn.execute(files("paprish_api").joinpath("schema.sql").read_text(encoding="utf-8"))
    return pool


def new_id() -> str:
    return uuid4().hex[:12]

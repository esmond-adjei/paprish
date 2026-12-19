import asyncio

from alembic import context
from sqlalchemy import Connection

from paprish_api.config import get_settings
from paprish_api.db import create_engine
from paprish_api.tables import metadata


def _run(conn: Connection) -> None:
    context.configure(connection=conn, target_metadata=metadata, render_as_batch=True)
    with context.begin_transaction():
        context.run_migrations()


async def _from_settings() -> None:
    engine = create_engine(get_settings().database_url)
    async with engine.begin() as conn:
        await conn.run_sync(_run)
    await engine.dispose()


conn: Connection | None = context.config.attributes.get("connection")
if conn is not None:
    _run(conn)
else:
    asyncio.run(_from_settings())

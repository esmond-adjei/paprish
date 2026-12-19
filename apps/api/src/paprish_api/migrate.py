"""Brings a database's tables up to date with Alembic."""

from importlib.resources import files

from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, inspect
from sqlalchemy.ext.asyncio import AsyncEngine

BASELINE = "0001"
# Columns schema.sql added after card_answers, so a library that has the table may still lack them.
LATE_COLUMNS = {"cards": ("archived", "edited"), "chat_messages": ("figures",)}
OLDER = "This database is older than the baseline; start the app from an earlier version first"


def config(conn: Connection | None = None) -> Config:
    cfg = Config()
    cfg.set_main_option("script_location", str(files("paprish_api") / "migrations"))
    cfg.attributes["connection"] = conn
    return cfg


def _upgrade(conn: Connection) -> None:
    cfg = config(conn)
    found = inspect(conn)
    tables = found.get_table_names()
    # A library made before migrations has every table of the baseline, so it only needs marking.
    if "alembic_version" not in tables and "papers" in tables:
        if "card_answers" not in tables:
            raise RuntimeError(OLDER)
        have = {(t, c["name"]) for t in LATE_COLUMNS for c in found.get_columns(t)}
        missing = [f"{t}.{n}" for t, names in LATE_COLUMNS.items() for n in names if (t, n) not in have]
        if missing:
            raise RuntimeError(f"{OLDER} (missing {', '.join(missing)})")
        command.stamp(cfg, BASELINE)
    command.upgrade(cfg, "head")


async def upgrade(engine: AsyncEngine) -> None:
    async with engine.connect() as conn:
        await conn.execution_options(write=True)
        await conn.run_sync(_upgrade)
        await conn.commit()

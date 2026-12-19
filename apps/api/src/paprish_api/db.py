"""The database: SQLite for the desktop, Postgres for a server, both through SQLAlchemy Core."""

import json
from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from sqlalchemy import JSON, DateTime, Dialect, Executable, RowMapping, Table, event
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine, create_async_engine
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.sql.compiler import SQLCompiler
from sqlalchemy.sql.functions import FunctionElement
from sqlalchemy.types import TypeDecorator

BUSY_MS = 30_000

Json = JSON(none_as_null=True).with_variant(JSONB(none_as_null=True), "postgresql")


class Stamp(TypeDecorator[datetime]):
    """A time with zone; SQLite keeps it as UTC text, and it always comes back aware."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        if value is not None and dialect.name == "sqlite" and value.tzinfo is not None:
            return value.astimezone(UTC).replace(tzinfo=None)
        return value

    def process_result_value(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        return value.replace(tzinfo=UTC) if value is not None and value.tzinfo is None else value


class now(FunctionElement[datetime]):  # noqa: N801
    type = Stamp()
    inherit_cache = True


class clock(FunctionElement[datetime]):  # noqa: N801
    """The time of the statement, not of the transaction."""

    type = Stamp()
    inherit_cache = True


@compiles(now, "postgresql")
def _pg_now(element: now, compiler: SQLCompiler, **kw: Any) -> str:
    return "now()"


@compiles(clock, "postgresql")
def _pg_clock(element: clock, compiler: SQLCompiler, **kw: Any) -> str:
    return "clock_timestamp()"


@compiles(now, "sqlite")
@compiles(clock, "sqlite")
def _sqlite_now(element: FunctionElement[datetime], compiler: SQLCompiler, **kw: Any) -> str:
    return "(strftime('%Y-%m-%d %H:%M:%f', 'now'))"


def utcnow() -> datetime:
    return datetime.now(UTC)


def new_id() -> str:
    return uuid4().hex


def engine_url(url: str) -> str:
    for plain in ("postgresql://", "postgres://"):
        if url.startswith(plain):
            return "postgresql+asyncpg://" + url.removeprefix(plain)
    return url


def _dumps(value: object) -> str:
    return json.dumps(value, ensure_ascii=False)


def _lower(value: str | None) -> str | None:
    return None if value is None else value.lower()


def create_engine(url: str) -> AsyncEngine:
    url = engine_url(url)
    if not url.startswith("sqlite"):
        return create_async_engine(url, pool_size=8, json_serializer=_dumps)
    engine = create_async_engine(url, json_serializer=_dumps)

    @event.listens_for(engine.sync_engine, "connect")
    def _connect(conn: Any, record: Any) -> None:
        # The driver's own BEGIN would hide transactions from SQLAlchemy; `_begin` issues them instead.
        conn.isolation_level = None
        cursor = conn.cursor()
        for pragma in ("foreign_keys = on", "journal_mode = wal", "synchronous = normal", f"busy_timeout = {BUSY_MS}"):
            cursor.execute(f"pragma {pragma}")
        cursor.close()
        # SQLite's own lower() and LIKE fold only ASCII; Postgres ILIKE folds every letter.
        conn.create_function("lower", 1, _lower, deterministic=True)

    @event.listens_for(engine.sync_engine, "begin")
    def _begin(conn: Any) -> None:
        # A transaction that reads before it writes must hold the write lock from the start, or SQLite fails it.
        conn.exec_driver_sql("begin immediate" if conn.get_execution_options().get("write") else "begin")

    return engine


class Database:
    """One engine, and helpers that each run one statement in its own transaction."""

    def __init__(self, engine: AsyncEngine) -> None:
        self.engine = engine
        self.dialect = engine.dialect.name

    def insert(self, table: Table) -> Any:
        """An insert that can take `on_conflict_do_*`, in this database's dialect."""
        return (sqlite.insert if self.dialect == "sqlite" else postgresql.insert)(table)

    @asynccontextmanager
    async def begin(self) -> AsyncIterator[AsyncConnection]:
        """A transaction that may read and then write; other writers wait until it ends."""
        async with self.engine.connect() as conn:
            await conn.execution_options(write=True)
            async with conn.begin():
                yield conn

    async def all(self, stmt: Executable) -> Sequence[RowMapping]:
        async with self.engine.begin() as conn:
            return (await conn.execute(stmt)).mappings().all()

    async def one(self, stmt: Executable) -> RowMapping | None:
        async with self.engine.begin() as conn:
            return (await conn.execute(stmt)).mappings().first()

    async def value(self, stmt: Executable) -> Any:
        async with self.engine.begin() as conn:
            return (await conn.execute(stmt)).scalar()

    async def run(self, stmt: Executable, rows: Sequence[dict[str, Any]] | None = None) -> int:
        """Rows changed; with `rows`, the statement runs once per row."""
        if rows is not None and not rows:
            return 0
        async with self.engine.begin() as conn:
            return (await conn.execute(stmt, rows)).rowcount

    async def close(self) -> None:
        await self.engine.dispose()


async def connect(url: str) -> Database:
    """Opens the database and brings its tables up to date."""
    from paprish_api.migrate import upgrade

    engine = create_engine(url)
    try:
        await upgrade(engine)
    except BaseException:
        await engine.dispose()
        raise
    return Database(engine)

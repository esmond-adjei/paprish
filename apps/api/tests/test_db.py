"""The database layer: migrations, concurrent use, and copying a library between databases."""

import asyncio
from datetime import date
from pathlib import Path

from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import Connection, text

from papergraph import PaperGraph, PaperStatus, ReadingBeat
from paprish_api import db
from paprish_api.config import Settings
from paprish_api.copy_db import copy
from paprish_api.migrate import config
from paprish_api.papers.sample import sample_graph_path
from paprish_api.stores import Stores
from paprish_api.tables import metadata


def _graph() -> PaperGraph:
    return PaperGraph.model_validate_json(sample_graph_path().read_text(encoding="utf-8"))


def _drift(conn: Connection) -> list[object]:
    return list(compare_metadata(MigrationContext.configure(conn), metadata))


def test_a_new_database_is_made_at_the_latest_tables(settings: Settings) -> None:
    async def check() -> list[object]:
        database = await db.connect(settings.database_url)
        try:
            async with database.engine.connect() as conn:
                return await conn.run_sync(_drift)
        finally:
            await database.close()

    assert asyncio.run(check()) == []


def test_a_library_from_before_migrations_is_kept_and_brought_up_to_date(postgres: str) -> None:
    async def run() -> None:
        engine = db.create_engine(postgres)
        async with engine.begin() as conn:
            await conn.run_sync(lambda c: command.upgrade(config(c), "0001"))
            await conn.execute(text("drop table alembic_version"))
            await conn.execute(
                text("insert into papers (id, title, source, status) values ('p1', 'Old', 'upload', 'ready')")
            )
            body = '{"kind": "own", "prompt": "Q", "answer": "A"}'
            await conn.execute(
                text(f"insert into cards (id, paper_id, made_by, body) values ('c1', 'p1', 'reader', '{body}')")
            )
            for day, correct in [("2026-01-01", True), ("2026-01-02", False), ("2026-01-02", True)]:
                await conn.execute(
                    text(
                        "insert into card_answers (card_id, day, sure, correct, box, due)"
                        f" values ('c1', '{day}', 'think', {correct}, 1, '{day}')"
                    )
                )
        await engine.dispose()

        database = await db.connect(postgres)
        try:
            stores = Stores.open(database, Path())
            assert (await stores.papers.require("p1")).title == "Old"
            card = await stores.cards.get("c1")
            assert card is not None
            assert card.memory is not None
            assert (card.memory.last, card.memory.correct) == (date(2026, 1, 2), True)
            await stores.cards.answer("c1", date(2026, 1, 3), "certain", False, False, 1, date(2026, 1, 4))
            ids = await database.all(text("select id from card_answers order by created_at"))
            assert [r["id"] for r in ids][:3] == ["1", "2", "3"]
            assert len(ids[3]["id"]) == 32
            async with database.engine.connect() as conn:
                assert await conn.run_sync(_drift) == []
        finally:
            await database.close()

    asyncio.run(run())


def test_concurrent_writers_never_find_the_database_locked(settings: Settings) -> None:
    async def run() -> None:
        database = await db.connect(settings.database_url)
        try:
            stores = Stores.open(database, settings.data_dir)
            paper = await stores.papers.create(title="Busy", source="upload", status=PaperStatus.READY)
            graph = _graph()
            beat = ReadingBeat(day=date(2026, 1, 1), pages={1: 2, 2: 3})
            versions = await asyncio.gather(*(stores.maps.save(paper.id, graph, None) for _ in range(20)))
            await asyncio.gather(
                *(stores.reading.add(paper.id, beat) for _ in range(20)),
                *(stores.papers.update(paper.id, title=f"Busy {i}") for i in range(20)),
                *(stores.papers.search() for _ in range(20)),
            )
            assert sorted(versions) == list(range(1, 21))
            assert (await stores.reading.for_paper(paper.id, beat.day)).pages == {1: 40, 2: 60}
        finally:
            await database.close()

    asyncio.run(run())


def test_copy_moves_a_whole_library_from_postgres_to_sqlite(postgres: str, tmp_path: Path) -> None:
    target = f"sqlite+aiosqlite:///{tmp_path}/copy.db"

    async def run() -> None:
        source = await db.connect(postgres)
        stores = Stores.open(source, tmp_path)
        keep = await stores.papers.create(title="Kept", source="upload", status=PaperStatus.READY, authors=["Ada é"])
        gone = await stores.papers.create(title="Copy", source="upload", status=PaperStatus.READY)
        await stores.maps.save(keep.id, _graph(), "m")
        await stores.reading.add(keep.id, ReadingBeat(day=date(2026, 1, 1), pages={1: 5}))
        await source.run(
            text(f"update papers set merged_into = '{keep.id}', deleted_at = now() where id = '{gone.id}'")
        )
        await source.close()

        assert (await copy(postgres, target))["papers"] == 2
        copied = Stores.open(await db.connect(target), tmp_path)
        try:
            assert [p.authors for p in await copied.papers.search()] == [["Ada é"]]
            assert (await copied.papers.get(gone.id, trashed=True)).merged_into == keep.id  # type: ignore[union-attr]
            assert await copied.maps.get(keep.id) is not None
            assert (await copied.reading.for_paper(keep.id, date(2026, 1, 1))).today == 5
        finally:
            await copied.papers.db.close()

    asyncio.run(run())

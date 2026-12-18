import asyncio
import os
from collections.abc import Iterator
from pathlib import Path
from uuid import uuid4

import asyncpg
import pytest
from fastapi.testclient import TestClient

from papergraph import DocModel
from paprish_api import main
from paprish_api.config import Settings
from paprish_api.papers import library
from paprish_api.testing import PDF, upload
from paprish_pipeline.sources import discover
from paprish_pipeline.sources.arxiv import ArxivMeta
from paprish_pipeline.sources.discover import Found
from paprish_pipeline.testing import FakeSelector, small_doc, small_paper_answers

SERVER = os.environ.get("PAPRISH_TEST_PG", "postgresql://paprish:paprish@localhost:5434")


async def _admin(sql: str) -> None:
    conn = await asyncpg.connect(f"{SERVER}/postgres", timeout=3)
    try:
        await conn.execute(sql)
    finally:
        await conn.close()


@pytest.fixture
def settings(tmp_path: Path) -> Iterator[Settings]:
    """A throwaway database, so tests never touch the real library."""
    name = f"paprish_test_{uuid4().hex[:8]}"
    try:
        asyncio.run(_admin(f"create database {name}"))
    except OSError:
        pytest.skip("Postgres is not running (make up)")
    yield Settings(data_dir=tmp_path, database_url=f"{SERVER}/{name}")
    asyncio.run(_admin(f"drop database {name} with (force)"))


@pytest.fixture
def client(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    async def parse(data: bytes, grobid_url: str, layout: object = None) -> DocModel:
        return small_doc()

    def no_download(folder: Path) -> None:
        raise OSError("tests never download models")

    async def meta(arxiv_id: str) -> ArxivMeta:
        return ArxivMeta(arxiv_id, "From arXiv", ["Ada Lovelace"], 2012)

    async def pdf(arxiv_id: str) -> bytes:
        return PDF

    async def nothing_found(data: bytes) -> None:
        return None

    async def found(query: str) -> list[Found]:
        return [Found("Radix sorting at scale", ["Bo"], 2025, "Fast radix.", arxiv_id="2501.00001", source="arXiv")]

    monkeypatch.setattr(main, "get_settings", lambda: settings)
    monkeypatch.setattr(library, "parse_pdf", parse)
    monkeypatch.setattr(library, "download_layout", no_download)
    monkeypatch.setattr(library, "fetch_meta", meta)
    monkeypatch.setattr(library, "fetch_pdf", pdf)
    monkeypatch.setattr(library, "lookup", nothing_found)
    monkeypatch.setattr(discover, "find", found)
    monkeypatch.setattr(library, "ModelSelector", lambda: FakeSelector(small_paper_answers()))
    with TestClient(main.create_app()) as c:
        yield c


@pytest.fixture
def stuck(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> str:
    """A paper whose parse never finishes."""

    async def hang(data: bytes, grobid_url: str, layout: object = None) -> DocModel:
        await asyncio.sleep(60)
        raise AssertionError

    monkeypatch.setattr(library, "parse_pdf", hang)
    paper_id: str = upload(client).json()["paper"]["id"]
    return paper_id

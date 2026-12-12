import asyncio
from typing import Any

import pytest
from fastapi.testclient import TestClient

from paprish_api import main
from paprish_api.config import Settings
from paprish_api.papers import library as papers_library
from paprish_api.settings import status
from paprish_api.testing import finish, upload
from paprish_llm import ModelSelector


def test_auto_map_builds_onadd(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    async def down(*_: object) -> Any:
        return []

    monkeypatch.setattr(status, "_choices", down)
    monkeypatch.setattr(status, "_answers", lambda *_: asyncio.sleep(0, False))
    assert client.put("/settings/auto-map", json={"auto_map": True}).json()["auto_map"] is True
    pid = upload(client).json()["paper"]["id"]
    assert finish(client, pid)["graph_version"] == 1


def test_model_choice_survives_a_restart(
    settings: Settings, client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def choices(*_: Any) -> list[Any]:
        return []

    async def down(*_: Any) -> bool:
        return False

    monkeypatch.setattr(papers_library, "ModelSelector", ModelSelector)
    monkeypatch.setattr(status, "_choices", choices)
    monkeypatch.setattr(status, "_answers", down)
    assert client.put("/settings/model", json={"model": "nowhere:x"}).status_code == 422
    assert client.put("/settings/model", json={"model": "local:other"}).json()["model"] == "local:other"
    with TestClient(main.create_app()) as restarted:
        body = restarted.get("/status").json()
    assert (body["model"], body["model_ready"], body["database"], body["parser"]) == ("local:other", False, True, False)

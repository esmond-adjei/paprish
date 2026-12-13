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


def test_a_provider_connects_with_its_key_kept_private_and_its_models_join_the_list(
    settings: Settings, client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from paprish_api.settings import providers
    from paprish_llm import ModelInfo, Preset, ProviderConfig

    asked: list[tuple[str, str | None]] = []

    async def listing(preset: Preset, config: ProviderConfig) -> list[ModelInfo]:
        asked.append((preset.id, config.key()))
        return [ModelInfo("claude-opus-5-5", "Claude Opus 5.5", 1000000, 128000)]

    async def none(*_: Any) -> list[Any]:
        return []

    monkeypatch.setattr(papers_library, "ModelSelector", ModelSelector)
    monkeypatch.setattr(providers, "list_models", listing)
    monkeypatch.setattr(status, "_choices", none)
    monkeypatch.setattr(status, "_answers", lambda *_: asyncio.sleep(0, False))

    presets = client.get("/settings/providers").json()["presets"]
    assert {"anthropic", "openai", "openrouter", "custom"} <= {p["id"] for p in presets}

    found = client.post("/settings/providers/models", json={"preset": "anthropic", "api_key": "sk-ant-secret1234"})
    assert found.json()["models"][0]["context_window"] == 1000000
    assert asked[-1] == ("anthropic", "sk-ant-secret1234")
    bad = client.post("/settings/providers/models", json={"preset": "custom", "base_url": "box:11434"})
    assert bad.json()["detail"] == "The address starts with http:// or https://"

    body = {"preset": "anthropic", "api_key": "sk-ant-secret1234", "models": found.json()["models"]}
    saved = client.post("/settings/providers", json=body).json()["connections"]
    assert saved == [
        {
            "id": "anthropic",
            "preset": "anthropic",
            "label": "Anthropic",
            "base_url": None,
            "key_hint": "1234",
            "models": found.json()["models"],
        }
    ]
    stored = settings.data_dir / "providers.json"
    assert stored.stat().st_mode & 0o777 == 0o600
    assert "sk-ant-secret1234" not in client.get("/settings/providers").text

    client.post("/settings/providers/models", json={"preset": "anthropic", "connection": "anthropic"})
    assert asked[-1] == ("anthropic", "sk-ant-secret1234")

    choice = client.get("/status").json()["choices"]
    assert {
        "ref": "anthropic:claude-opus-5-5",
        "name": "Claude Opus 5.5",
        "provider": "Anthropic",
        "local": False,
        "context_window": 1000000,
    } in choice
    assert client.put("/settings/model", json={"model": "anthropic:claude-opus-5-5"}).json()["model_ready"] is True

    kept = {"preset": "anthropic", "models": found.json()["models"]}
    assert client.put("/settings/providers/anthropic", json=kept).json()["connections"][0]["key_hint"] == "1234"
    assert client.delete("/settings/providers/anthropic").status_code == 204
    assert client.get("/settings/providers").json()["connections"] == []
    assert client.get("/status").json()["model_ready"] is False


def test_a_server_of_ones_own_needs_an_address_and_gets_a_name_of_its_own(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def none(*_: Any) -> list[Any]:
        return []

    monkeypatch.setattr(papers_library, "ModelSelector", ModelSelector)
    monkeypatch.setattr(status, "_choices", none)
    model = [{"id": "qwen4:35b", "name": "qwen4:35b", "context_window": 262144}]
    assert client.post("/settings/providers", json={"preset": "custom", "models": model}).status_code == 422
    assert client.post("/settings/providers", json={"preset": "openai", "models": model}).status_code == 422
    body = {"preset": "custom", "label": "Lab box", "base_url": "http://box:11434/v1/", "models": model}
    conns = client.post("/settings/providers", json=body).json()["connections"]
    assert (conns[0]["id"], conns[0]["base_url"], conns[0]["key_hint"]) == ("lab-box", "http://box:11434/v1", None)
    again = client.post("/settings/providers", json=body).json()["connections"]
    assert [c["id"] for c in again] == ["lab-box", "lab-box-2"]
    local = next(c for c in client.get("/status").json()["choices"] if c["ref"] == "lab-box:qwen4:35b")
    assert local["local"] is True


def test_asking_a_paid_provider_without_a_key_says_what_is_missing(client: TestClient) -> None:
    r = client.post("/settings/providers/models", json={"preset": "openai"})
    assert (r.status_code, r.json()["detail"]) == (502, "Add an API key first")

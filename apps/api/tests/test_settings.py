import asyncio
import json
import time
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from paprish_api import main
from paprish_api.config import Settings
from paprish_api.papers import library as papers_library
from paprish_api.settings import status
from paprish_api.testing import finish, upload
from paprish_llm import ModelSelector
from paprish_pipeline.testing import small_doc


def test_auto_map_builds_onadd(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    async def down(*_: object) -> Any:
        return []

    monkeypatch.setattr(status, "_choices", down)
    assert client.put("/settings/auto-map", json={"auto_map": True}).json()["auto_map"] is True
    pid = upload(client).json()["paper"]["id"]
    assert finish(client, pid)["graph_version"] == 1


@pytest.mark.parametrize("again", ["restart", "retry", "restore"])
def test_auto_map_is_remembered_when_reading_starts_again(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, again: str
) -> None:
    async def hang(*_: Any) -> None:
        await asyncio.sleep(60)

    async def quick(*_: Any) -> Any:
        return small_doc()

    def read_again(c: TestClient) -> None:
        monkeypatch.setattr(papers_library, "parse_pdf", quick)
        if again == "retry":
            c.post(f"/papers/{pid}/cancel")
            c.post(f"/papers/{pid}/retry")
        elif again == "restore":
            c.delete(f"/papers/{pid}")
            c.post(f"/trash/{pid}/restore")
        assert finish(c, pid)["graph_version"] == 1

    monkeypatch.setattr(papers_library, "parse_pdf", hang)
    with TestClient(main.create_app()) as c:
        c.portal.call(c.app.state.library.set_auto_map, True)  # type: ignore[attr-defined,union-attr]
        pid = upload(c).json()["paper"]["id"]
        while (c.get(f"/papers/{pid}").json()["progress"] or {}).get("percent") != 12:
            time.sleep(0.01)
        if again != "restart":
            read_again(c)
    if again == "restart":
        with TestClient(main.create_app()) as restarted:
            read_again(restarted)


def test_model_choice_survives_a_restart(
    settings: Settings, client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def choices(*_: Any) -> list[Any]:
        return []

    monkeypatch.setattr(papers_library, "ModelSelector", ModelSelector)
    monkeypatch.setattr(status, "_choices", choices)
    assert client.put("/settings/model", json={"model": "nowhere:x"}).status_code == 422
    assert client.put("/settings/model", json={"model": "local:other"}).json()["model"] == "local:other"
    with TestClient(main.create_app()) as restarted:
        body = restarted.get("/status").json()
    assert (body["model"], body["model_ready"], body["database"]) == ("local:other", False, True)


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
        "agent": False,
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


def test_a_server_removed_before_any_model_was_chosen_is_forgotten_at_once(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(papers_library, "ModelSelector", ModelSelector)
    box = {"preset": "custom", "label": "Box", "base_url": "http://box/v1", "models": [{"id": "m", "name": "M"}]}
    client.post("/settings/providers", json=box)
    library = client.app.state.library  # type: ignore[attr-defined]
    assert "box" in library.selector.settings.providers
    client.delete("/settings/providers/box")
    assert "box" not in library.selector.settings.providers


def test_asking_a_paid_provider_without_a_key_says_what_is_missing(client: TestClient) -> None:
    r = client.post("/settings/providers/models", json={"preset": "openai"})
    assert (r.status_code, r.json()["detail"]) == (502, "Add an API key first")


def test_an_agent_connects_answers_questions_and_never_builds_maps(
    settings: Settings, client: TestClient, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    import shlex
    import sys

    from paprish_api.testing import add

    async def none(*_: Any) -> list[Any]:
        return []

    monkeypatch.setattr(papers_library, "ModelSelector", ModelSelector)
    monkeypatch.setattr(status, "_choices", none)
    fake = Path(__file__).parents[3] / "packages/llm/tests/fake_acp_agent.py"
    command = shlex.join([sys.executable, str(fake), "ok", str(tmp_path / "journal")])

    presets = {p["id"]: p for p in client.get("/settings/agents").json()["presets"]}
    assert presets["opencode"]["command"] == "opencode acp"
    assert presets["claude-code"]["install"]
    assert client.post("/settings/agents/check", json={"command": command}).json() == {
        "name": "Fake Agent",
        "version": "1.2.3",
    }
    missing = client.post("/settings/agents/check", json={"command": "no-such-agent-xyz --acp"})
    assert missing.status_code == 502
    assert "Could not start no-such-agent-xyz" in missing.json()["detail"]

    agents = client.post("/settings/agents", json={"preset": "custom", "label": "Fake", "command": command}).json()
    assert agents["agents"] == [{"id": "fake", "preset": "custom", "label": "Fake", "command": command}]
    choice = next(c for c in client.get("/status").json()["choices"] if c["ref"] == "fake:agent")
    assert (choice["agent"], choice["name"]) == (True, "Fake")
    mapped = client.put("/settings/model", json={"model": "fake:large"}).json()
    assert (mapped["model"], mapped["model_ready"]) == ("fake:large", True)
    assert client.put("/settings/chat-model", json={"model": "fake:agent"}).json()["chat_model"] == "fake:agent"

    pid = add(client, build=False)
    sent = [
        json.loads(line[5:])
        for line in client.post(f"/papers/{pid}/chat", json={"question": "How fast?"}).text.splitlines()
        if line.startswith("data:")
    ]
    answer = sent[-1]["message"]
    assert (sent[-1]["kind"], answer["model"]) == ("answer", "fake:agent")
    assert answer["content"].startswith("Sorted fast")
    assert "Paprish declined: Read paper.md" in answer["thinking"]
    assert "How fast?" in (tmp_path / "journal").read_text()

    assert client.get("/settings/agents/fake/models").json() == {
        "agent": "fake",
        "current": "small",
        "options": [{"value": "small", "name": "Small"}, {"value": "large", "name": "Large"}],
        "new": [],
        "stale": False,
    }
    assert client.get("/settings/agents/nobody/models").status_code == 404
    assert client.put("/settings/chat-model", json={"model": "fake:large"}).json()["chat_model"] == "fake:large"
    client.post(f"/papers/{pid}/chat", json={"question": "And the cost?"})
    assert "session/set_config_option:large" in (tmp_path / "journal").read_text()

    assert client.delete("/settings/agents/fake").status_code == 204
    after = client.get("/status").json()
    assert after["chat_model"] is None
    assert not after["model"].startswith("fake:")


def test_an_agents_models_are_kept_shown_at_once_and_new_ones_marked_until_seen(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from paprish_api.settings import agents
    from paprish_llm.providers.acp import AgentModel
    from paprish_llm.providers.acp import AgentModels as Found

    listed = ["small"]
    asked: list[int] = []

    async def listing(*_: Any) -> Found:
        asked.append(1)
        return Found(current="small", options=[AgentModel(value=v, name=v.title()) for v in listed])

    monkeypatch.setattr(agents, "agent_models", listing)
    monkeypatch.setattr(papers_library, "ModelSelector", ModelSelector)
    client.post("/settings/agents", json={"preset": "custom", "label": "Fake", "command": "fake-agent --acp"})
    url = "/settings/agents/fake/models"

    assert client.get(url).json()["new"] == []
    assert client.get(url).json()["stale"] is False
    assert len(asked) == 1
    listed.append("large")
    assert client.get(url, params={"fresh": True}).json()["new"] == ["large"]
    monkeypatch.setattr(agents, "MODELS_SECONDS", -1)
    kept = client.get(url).json()
    assert (kept["stale"], kept["new"], len(asked)) == (True, ["large"], 2)
    assert client.post(f"{url}/seen").status_code == 204
    assert client.get(url).json()["new"] == []
    assert client.get(url, params={"fresh": True}).json()["new"] == []


def test_the_first_paper_downloads_the_reader_and_is_read_with_it(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    read_with: list[object] = []
    model = object()
    downloaded: list[Path] = []

    async def parse(data: bytes, layout: object = None) -> Any:
        read_with.append(layout)
        return small_doc()

    monkeypatch.setattr(papers_library, "parse_pdf", parse)
    monkeypatch.setattr(papers_library, "load_layout", lambda folder: model if downloaded else None)
    monkeypatch.setattr(papers_library, "download_layout", downloaded.append)
    finish(client, upload(client).json()["paper"]["id"])
    assert len(downloaded) == 1
    assert read_with == [model]

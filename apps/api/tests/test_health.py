import pytest
from fastapi.testclient import TestClient

from paprish_api import main
from paprish_api.main import app


def test_healthz() -> None:
    assert TestClient(app).get("/healthz").json() == {"status": "ok"}


@pytest.mark.parametrize(("pg", "vk", "code"), [(True, True, 200), (False, True, 503), (True, False, 503)])
def test_readyz(monkeypatch: pytest.MonkeyPatch, pg: bool, vk: bool, code: int) -> None:
    async def fake_pg(_: str) -> bool:
        return pg

    async def fake_vk(_: str) -> bool:
        return vk

    monkeypatch.setattr(main, "_postgres_ok", fake_pg)
    monkeypatch.setattr(main, "_valkey_ok", fake_vk)
    res = TestClient(app).get("/readyz")
    assert res.status_code == code
    assert res.json()["status"] == ("ok" if code == 200 else "down")


def test_openapi_lists_ops_routes() -> None:
    paths = TestClient(app).get("/openapi.json").json()["paths"]
    assert {"/healthz", "/readyz"} <= paths.keys()


def test_llm_models_lists_stages_and_hides_keys(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-secret")
    res = TestClient(app).get("/llm/models")
    assert res.status_code == 200
    body = res.json()
    assert {s["stage"] for s in body["stages"]} == {"section", "synthesis", "references", "verify"}
    assert any(p["name"] == "local" for p in body["providers"])
    assert "sk-secret" not in res.text

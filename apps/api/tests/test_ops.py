from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from paprish_api import main, ops
from paprish_api.config import Settings
from paprish_api.main import app
from paprish_pipeline import JobRunner


def test_lifespan_owns_job_runner(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    settings = Settings(data_dir=tmp_path / "data", database_url="postgresql://x@127.0.0.1:1/x")
    monkeypatch.setattr(main, "get_settings", lambda: settings)
    with TestClient(main.create_app(), base_url="http://localhost") as client:
        assert isinstance(client.app.state.jobs, JobRunner)  # type: ignore[attr-defined]
        assert client.get("/papers").status_code == 503
    assert (tmp_path / "data").is_dir()


@pytest.mark.parametrize(("pg", "code"), [(True, 200), (False, 503)])
def test_health_is_always_ok_and_readiness_follows_the_database(
    monkeypatch: pytest.MonkeyPatch, pg: bool, code: int
) -> None:
    async def fake_pg(_: str) -> bool:
        return pg

    monkeypatch.setattr(ops, "database_ok", fake_pg)
    client = TestClient(app, base_url="http://localhost")
    assert client.get("/healthz").json() == {"status": "ok"}
    res = client.get("/readyz")
    assert res.status_code == code
    assert res.json()["status"] == ("ok" if code == 200 else "down")


def test_llm_models_lists_stages_and_hides_keys(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-secret")
    res = TestClient(app, base_url="http://localhost").get("/llm/models")
    assert res.status_code == 200
    body = res.json()
    stages = {"terms", "section", "synthesis", "references", "verify", "chat", "eval"}
    assert {s["stage"] for s in body["stages"]} == stages
    assert any(p["name"] == "local" for p in body["providers"])
    assert "sk-secret" not in res.text

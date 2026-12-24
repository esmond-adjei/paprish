import asyncio
import signal
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from starlette.testclient import WebSocketDenialResponse
from starlette.websockets import WebSocketDisconnect

from paprish_api import main
from paprish_api.config import Settings
from paprish_api.local import exit_with_parent

ORIGIN = "http://127.0.0.1:3100"


def make_client(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, token: str | None, hosts: list[str] | None = None
) -> TestClient:
    settings = Settings(
        data_dir=tmp_path,
        database_url="postgresql://x@127.0.0.1:1/x",
        token=token,
        cors_origins=[ORIGIN],
        allowed_hosts=hosts or [],
    )
    monkeypatch.setattr(main, "get_settings", lambda: settings)
    return TestClient(main.create_app(), base_url="http://127.0.0.1:8000")


@pytest.mark.parametrize("headers", [{}, {"X-Paprish-Token": "wrong"}])
def test_requests_without_the_right_token_are_refused(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, headers: dict[str, str]
) -> None:
    res = make_client(monkeypatch, tmp_path, "s3cret").get("/healthz", headers=headers)
    assert res.status_code == 401


def test_requests_with_the_token_pass(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    res = make_client(monkeypatch, tmp_path, "s3cret").get("/healthz", headers={"X-Paprish-Token": "s3cret"})
    assert res.json() == {"status": "ok"}


def test_cors_preflight_passes_without_the_token(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    res = make_client(monkeypatch, tmp_path, "s3cret").options(
        "/papers", headers={"Origin": ORIGIN, "Access-Control-Request-Method": "GET"}
    )
    assert res.status_code == 200
    assert res.headers["access-control-allow-origin"] == ORIGIN


def test_a_refusal_still_carries_cors_headers(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    res = make_client(monkeypatch, tmp_path, "s3cret").get("/healthz", headers={"Origin": ORIGIN})
    assert res.status_code == 401
    assert res.headers["access-control-allow-origin"] == ORIGIN


def test_without_a_token_setting_nothing_is_checked(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    assert make_client(monkeypatch, tmp_path, None).get("/healthz").status_code == 200


def test_a_websocket_without_the_token_is_closed(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    with (
        make_client(monkeypatch, tmp_path, "s3cret") as client,
        pytest.raises(WebSocketDisconnect) as closed,
        client.websocket_connect("ws://127.0.0.1:8000/speech/ws/transcribe"),
    ):
        pass
    assert closed.value.code == 1008


def test_the_desktop_app_can_ask_the_server_to_stop(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    raised: list[int] = []
    monkeypatch.setattr(signal, "raise_signal", raised.append)
    client = make_client(monkeypatch, tmp_path, "s3cret")
    assert client.post("/shutdown").status_code == 401
    assert client.post("/shutdown", headers={"X-Paprish-Token": "s3cret"}).status_code == 202
    assert raised == [signal.SIGTERM]
    assert make_client(monkeypatch, tmp_path, None).post("/shutdown").status_code == 404


def test_only_this_machines_names_and_the_ones_allowed_are_answered(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    client = make_client(monkeypatch, tmp_path, None, ["speech.lan"])
    for host in ("localhost:8000", "127.0.0.1:8000", "[::1]:8000", "speech.lan"):
        assert client.get("/healthz", headers={"Host": host}).status_code == 200, host
    evil = {"Host": "evil.example:8000", "Origin": "http://evil.example:8000"}
    ran = tmp_path / "ran"
    assert client.post("/settings/agents/check", json={"command": f"touch {ran}"}, headers=evil).status_code == 400
    assert not ran.exists()
    with (
        pytest.raises(WebSocketDenialResponse),
        client.websocket_connect("ws://evil.example:8000/speech/ws/transcribe", headers={"Origin": ORIGIN}),
    ):
        pass


async def test_the_server_stops_once_the_desktop_app_is_gone(monkeypatch: pytest.MonkeyPatch) -> None:
    parent = await asyncio.create_subprocess_exec(sys.executable, "-c", "import time; time.sleep(30)")
    raised: list[int] = []
    monkeypatch.setenv("PAPRISH_PARENT_PID", str(parent.pid))
    monkeypatch.setattr(signal, "raise_signal", raised.append)
    parent.kill()
    await parent.wait()
    await exit_with_parent(every=0.01)
    assert raised == [signal.SIGTERM]

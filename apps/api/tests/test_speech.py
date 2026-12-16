from collections.abc import Iterator

import numpy as np
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from paprish_api.speech.router import router
from paprish_speech import PARTS, NotInstalledError, PartStatus


class FakeFiles:
    def __init__(self) -> None:
        self.started: list[str] = []

    def start(self, part: str) -> None:
        self.started.append(part)

    async def stop(self, part: str) -> None:
        self.started.remove(part)


class FakeSpeech:
    def __init__(self) -> None:
        self.files = FakeFiles()
        self.can_speak = False
        self.dictation: str | None = None
        self.languages: list[str] = []
        self.voices = ["af_heart"]

    def status(self) -> list[PartStatus]:
        return [PartStatus(p, 10, 0, "downloading" if p in self.files.started else "absent") for p in PARTS]

    async def speak(self, text: str, name: str, speed: float) -> np.ndarray:
        if not self.can_speak:
            raise NotInstalledError
        return np.zeros(240, np.float32)

    def listen(self, *_: object) -> None:
        raise NotInstalledError


@pytest.fixture
def speech() -> FakeSpeech:
    return FakeSpeech()


@pytest.fixture
def page(speech: FakeSpeech) -> Iterator[TestClient]:
    app = FastAPI()
    app.state.speech = speech
    app.include_router(router)
    with TestClient(app) as c:
        yield c


def test_a_part_is_downloaded_and_stopped(page: TestClient) -> None:
    states = {p["id"]: p["state"] for p in page.post("/speech/parts/voice").json()}
    assert states["voice"] == "downloading"
    assert page.post("/speech/parts/voice/stop").json()[0]["state"] == "absent"
    assert page.post("/speech/parts/elsewhere").status_code == 422


def test_reading_aloud_asks_for_the_voice_first(page: TestClient, speech: FakeSpeech) -> None:
    said = {"input": "Hello.", "response_format": "pcm"}
    refused = page.post("/speech/v1/audio/speech", json=said)
    assert refused.status_code == 503
    assert "Settings" in refused.json()["detail"]
    speech.can_speak = True
    heard = page.post("/speech/v1/audio/speech", json=said)
    assert heard.headers["content-type"] == "audio/L16;rate=24000;channels=1"
    assert len(heard.content) == 480
    assert page.post("/speech/v1/audio/speech", json={**said, "voice": "nobody"}).status_code == 400


def test_dictation_says_what_is_missing(page: TestClient) -> None:
    with page.websocket_connect("/speech/ws/transcribe") as socket:
        socket.send_json({"type": "start"})
        assert socket.receive_json()["code"] == "not_installed"


def test_another_website_cannot_dictate(page: TestClient) -> None:
    with (
        pytest.raises(WebSocketDisconnect),
        page.websocket_connect("/speech/ws/transcribe", headers={"origin": "https://elsewhere.test"}),
    ):
        pass

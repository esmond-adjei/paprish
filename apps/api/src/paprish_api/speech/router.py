"""Voice on this computer: its downloads, and the calls whisper-live's client makes."""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response, WebSocket, status
from pydantic import BaseModel, Field

from papergraph import SpeechPart
from paprish_api.config import get_settings
from paprish_api.speech.dictation import serve
from paprish_speech import NotInstalledError, PartId, Speech, pcm16, wav
from paprish_speech.voice import DEFAULT_VOICE, MODEL, RATE

router = APIRouter(prefix="/speech", tags=["speech"])


def get_speech(request: Request) -> Speech:
    speech: Speech = request.app.state.speech
    return speech


Voice = Annotated[Speech, Depends(get_speech)]


class SpeakIn(BaseModel):
    input: str = Field(min_length=1, max_length=4096)
    voice: str | None = None
    speed: float = Field(default=1.0, ge=0.5, le=2.0)
    response_format: Literal["wav", "pcm"] = "wav"


def _parts(speech: Speech) -> list[SpeechPart]:
    return [SpeechPart(**vars(p)) for p in speech.status()]


@router.get("/parts")
async def parts(speech: Voice) -> list[SpeechPart]:
    return _parts(speech)


@router.post("/parts/{part}", status_code=status.HTTP_202_ACCEPTED)
async def download(speech: Voice, part: PartId) -> list[SpeechPart]:
    speech.files.start(part)
    return _parts(speech)


@router.post("/parts/{part}/stop")
async def stop(speech: Voice, part: PartId) -> list[SpeechPart]:
    await speech.files.stop(part)
    return _parts(speech)


@router.delete("/parts/{part}")
async def remove(speech: Voice, part: PartId) -> list[SpeechPart]:
    await speech.remove(part)
    return _parts(speech)


@router.get("/health")
async def health(speech: Voice) -> dict[str, object]:
    ready = speech.dictation is not None
    return {
        "status": "ok",
        "ready": ready,
        "model": speech.dictation or "",
        "languages": speech.languages,
        "error": None,
        "speech": {
            "ready": speech.can_speak,
            "model": MODEL,
            "voices": speech.voices,
            "voice": DEFAULT_VOICE if speech.can_speak else None,
            "error": None,
        },
    }


@router.post("/v1/audio/speech")
async def speak(speech: Voice, body: SpeakIn) -> Response:
    """One sentence or a few, read aloud."""
    if not body.input.strip():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Nothing to say")
    name = body.voice or DEFAULT_VOICE
    if speech.can_speak and name not in speech.voices:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Unknown voice {name!r}")
    try:
        samples = await speech.speak(body.input, name, body.speed)
    except NotInstalledError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Download the voice in Settings, under Voice") from exc
    if body.response_format == "pcm":
        return Response(pcm16(samples), media_type=f"audio/L16;rate={RATE};channels=1")
    return Response(wav(samples, RATE), media_type="audio/wav")


@router.websocket("/ws/transcribe")
async def transcribe(socket: WebSocket) -> None:
    # Browsers do not apply CORS to sockets, so without this any website could use the microphone's server.
    origin = socket.headers.get("origin")
    if origin is not None and origin not in get_settings().cors_origins:
        await socket.close(status.WS_1008_POLICY_VIOLATION)
        return
    await serve(socket, socket.app.state.speech)

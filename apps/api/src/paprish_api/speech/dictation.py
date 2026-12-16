"""Live dictation over a socket, in whisper-live's protocol: JSON text frames for control, raw PCM for sound."""

import asyncio
import json

import structlog
from fastapi import WebSocket, WebSocketDisconnect, status

from paprish_speech import RATE, NotInstalledError, PcmStream, Recording, Speech
from paprish_speech.recording import Send

log = structlog.get_logger()

IDLE_SECONDS = 120


class RefusedError(Exception):
    """Something the page must change or tell the reader; ends the connection."""

    def __init__(self, code: str, message: str, close: int = status.WS_1008_POLICY_VIOLATION) -> None:
        super().__init__(message)
        self.code = code
        self.close = close


async def serve(socket: WebSocket, speech: Speech) -> None:
    await socket.accept()
    try:
        await _converse(socket, speech)
    except WebSocketDisconnect:
        pass
    except RefusedError as exc:
        await _fail(socket, exc)
    except Exception:
        log.exception("dictation failed")
        await _fail(socket, RefusedError("internal", "Dictation stopped working.", status.WS_1011_INTERNAL_ERROR))


async def _fail(socket: WebSocket, exc: RefusedError) -> None:
    try:
        await socket.send_json({"type": "error", "code": exc.code, "message": str(exc)})
        await socket.close(exc.close)
    except WebSocketDisconnect, RuntimeError:
        log.info("dictation page already gone")


async def _converse(socket: WebSocket, speech: Speech) -> None:
    recording: Recording | None = None

    async def send(message: dict[str, object]) -> None:
        try:
            await socket.send_json(message)
        except RuntimeError as exc:
            # Starlette reports a send after the page closed as a RuntimeError.
            raise WebSocketDisconnect(1006) from exc

    try:
        while True:
            try:
                event = await asyncio.wait_for(socket.receive(), IDLE_SECONDS)
            except TimeoutError:
                raise RefusedError("idle", "Closed after a long silence.", status.WS_1000_NORMAL_CLOSURE) from None
            if event["type"] == "websocket.disconnect":
                return
            if (data := event.get("bytes")) is not None:
                if recording:
                    try:
                        await recording.feed(data)
                    except ValueError as exc:
                        raise RefusedError("bad_audio", str(exc)) from exc
                continue
            message = _parse(event.get("text"))
            kind = message.get("type")
            if kind == "start":
                if recording:
                    await recording.cancel()
                recording = _start(message, speech, send)
                await send(
                    {"type": "ready", "model": speech.dictation, "sample_rate": message.get("sample_rate", RATE)}
                )
            elif kind == "stop":
                if recording:
                    await recording.finish()
                await send({"type": "done", "text": recording.text if recording else ""})
                recording = None
            else:
                raise RefusedError("bad_message", f"Unknown message type {kind!r}")
    finally:
        if recording:
            await recording.cancel()


def _parse(text: str | None) -> dict[str, object]:
    try:
        message = json.loads(text or "")
    except json.JSONDecodeError:
        message = None
    if not isinstance(message, dict):
        raise RefusedError("bad_message", "Messages must be JSON objects")
    return message


def _start(message: dict[str, object], speech: Speech, send: Send) -> Recording:
    language = message.get("language") or None
    if language is not None and not isinstance(language, str):
        raise RefusedError("bad_language", "language must be text")
    if speech.dictation and language and language not in speech.languages:
        raise RefusedError("bad_language", f"The downloaded dictation model doesn't support {language!r}.")
    try:
        pcm = PcmStream(message.get("format", "pcm_f32le"), message.get("sample_rate", RATE))
    except ValueError as exc:
        raise RefusedError("bad_format", str(exc)) from exc
    try:
        return speech.listen(send, pcm, language)
    except NotInstalledError as exc:
        raise RefusedError("not_installed", "Download dictation in Settings, under Voice.") from exc

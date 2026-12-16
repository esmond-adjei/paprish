"""One recording: audio in, partial and final text out."""

import asyncio
import time
from collections import deque
from collections.abc import Awaitable, Callable

from paprish_speech.audio import RATE, PcmStream, Samples
from paprish_speech.hearing import Ear
from paprish_speech.vad import Detect, Segmenter, Utterance

# Past this backlog we stop reading the socket, so the sender waits; nothing is dropped.
MAX_BACKLOG_SECONDS = 300
PREVIEW_EVERY = 0.5
# Share of time live previews may keep the model busy.
PREVIEW_LOAD = 0.33
# Given less than this, models guess a word like "Yeah".
MIN_PREVIEW_SECONDS = 1.0
# Past this much unsettled audio, a preview keeps the text of the first part for good.
SETTLE_SECONDS = 3.0

Send = Callable[[dict[str, object]], Awaitable[None]]


class Recording:
    def __init__(self, ear: Ear, detect: Detect, send: Send, pcm: PcmStream) -> None:
        self._ear = ear
        self._send = send
        self._pcm = pcm
        self._segmenter = Segmenter(detect)
        self._pending: deque[Utterance] = deque()
        self._wake = asyncio.Event()
        self._room = asyncio.Event()
        self._room.set()
        self._finishing = False
        self._received = 0
        self._previewed = 0
        self._preview_after = 0.0
        self._partial = ""
        self._settled = (0.0, 0, "")  # utterance start, samples, their text
        self._whole = (0.0, 0, "")
        self.text = ""
        self.worker = asyncio.create_task(self._work())

    async def feed(self, data: bytes) -> None:
        self._add(self._pcm.feed(data))
        if not self._room.is_set() and not self.worker.done():
            room = asyncio.ensure_future(self._room.wait())
            await asyncio.wait({room, self.worker}, return_when=asyncio.FIRST_COMPLETED)
            room.cancel()
        if self.worker.done():
            self.worker.result()

    async def finish(self) -> None:
        """Transcribes everything received, then returns."""
        self._add(self._pcm.flush())
        self._pending.extend(self._segmenter.flush())
        self._finishing = True
        self._wake.set()
        await self.worker

    async def cancel(self) -> None:
        self.worker.cancel()
        await asyncio.gather(self.worker, return_exceptions=True)

    def _add(self, audio: Samples) -> None:
        self._received += audio.size
        self._pending.extend(self._segmenter.feed(audio))
        if sum(u.audio.size for u in self._pending) > MAX_BACKLOG_SECONDS * RATE:
            self._room.clear()
        self._wake.set()

    async def _work(self) -> None:
        while True:
            self._wake.clear()
            if self._pending:
                await self._finalize(self._pending.popleft())
                if not self._pending:
                    self._room.set()
            elif self._finishing:
                return
            elif current := self._preview_due():
                await self._preview(current)
            else:
                await self._wake.wait()

    def _preview_due(self) -> Utterance | None:
        fresh = self._received - self._previewed
        if fresh < PREVIEW_EVERY * RATE or time.monotonic() < self._preview_after:
            return None
        current = self._segmenter.current()
        if not current or current.audio.size < MIN_PREVIEW_SECONDS * RATE:
            return None
        if self._whole[:2] == (current.start, current.audio.size):
            return None
        return current

    async def _hear_so_far(self, utterance: Utterance) -> str:
        audio, start = utterance.audio, utterance.start
        if utterance.paused:
            # Probably the end, so transcribed whole: the final text may then be ready.
            text = await self._ear.finish(utterance)
            self._whole = (start, audio.size, text)
            return text
        if self._settled[0] != start:
            self._settled = (start, 0, "")
        _, done, before = self._settled
        if audio.size - done > SETTLE_SECONDS * RATE:
            cut = utterance.quietest((done + audio.size) // 2, audio.size)
            more = await self._ear.transcribe(audio[done:cut])
            done, before = cut, f"{before} {more}".strip()
            self._settled = (start, done, before)
        if audio.size - done < MIN_PREVIEW_SECONDS * RATE:
            return before or self._partial
        rest = await self._ear.transcribe(audio[done:])
        return f"{before} {rest}".strip()

    async def _preview(self, utterance: Utterance) -> None:
        self._previewed = self._received
        started = time.monotonic()
        text = await self._hear_so_far(utterance)
        now = time.monotonic()
        self._preview_after = now + (now - started) * (1 / PREVIEW_LOAD - 1)
        # A finished utterance is queued: its final text supersedes this preview.
        if not self._pending and not self._finishing and text != self._partial:
            self._partial = text
            await self._send({"type": "partial", "text": text})

    async def _finalize(self, utterance: Utterance) -> None:
        if self._whole[:2] == (utterance.start, utterance.audio.size):
            text = self._whole[2]
        else:
            text = await self._ear.finish(utterance)
        if not text and not self._partial:
            return
        self._partial = ""
        self.text = f"{self.text} {text}".strip()
        segment = {"text": text, "start": round(utterance.start, 2), "end": round(utterance.end, 2)}
        await self._send({"type": "final", "text": self.text, "segment": segment})

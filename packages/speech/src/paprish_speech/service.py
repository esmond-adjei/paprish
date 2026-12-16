"""Everything speech can do with the parts that are downloaded."""

import asyncio
from functools import lru_cache
from pathlib import Path

from paprish_speech import voice
from paprish_speech.audio import PcmStream, Samples
from paprish_speech.files import DETECTOR, Files, PartId, PartStatus
from paprish_speech.hearing import EUROPEAN, Ear, Parakeet
from paprish_speech.recording import Recording, Send
from paprish_speech.resident import Resident
from paprish_speech.vad import VoiceDetector

IDLE_SECONDS = 10 * 60
# The one that hears more languages comes first when both are here.
DICTATION: dict[PartId, str] = {"dictation-europe": "v3", "dictation": "v2"}


class NotInstalledError(Exception):
    pass


class Speech:
    def __init__(self, root: Path, files: Files | None = None) -> None:
        self.files = files or Files(root)
        self.reader = voice.Kokoro(self.files.folder("voice"))
        self._voice = Resident(self.reader, voice.MODEL)
        self._ears = {part: self._ear(part) for part in DICTATION}
        self._names = lru_cache(1)(voice.voices)

    def _ear(self, part: PartId) -> Ear:
        engine = Parakeet(self.files.folder(part), DICTATION[part])
        return Ear(engine, engine.model)

    def status(self) -> list[PartStatus]:
        return [self.files.status(part) for part in self.files.parts]

    @property
    def can_speak(self) -> bool:
        return self.files.ready("voice")

    @property
    def dictation(self) -> PartId | None:
        return next((part for part in DICTATION if self.files.ready(part)), None)

    @property
    def languages(self) -> list[str]:
        return EUROPEAN if self.dictation == "dictation-europe" else ["en"] if self.dictation else []

    @property
    def voices(self) -> list[str]:
        return self._names(self.files.folder("voice")) if self.can_speak else []

    async def speak(self, text: str, name: str, speed: float) -> Samples:
        if not self.can_speak:
            raise NotInstalledError
        return await self._voice.run(lambda: self.reader.speak(text, name, speed))

    def listen(self, send: Send, pcm: PcmStream, language: str | None = None) -> Recording:
        # The English model hears English best, so it is used when both are here.
        part = "dictation" if language == "en" and self.files.ready("dictation") else self.dictation
        if part is None:
            raise NotInstalledError
        ear = self._ears[part]
        ear.wake()
        return Recording(ear, VoiceDetector(self.files.folder(part) / DETECTOR.name), send, pcm)

    async def remove(self, part: PartId) -> None:
        await (self._voice if part == "voice" else self._ears[part]).let_go()
        await self.files.remove(part)

    async def let_go_when_idle(self) -> None:
        while True:
            await asyncio.sleep(60)
            for model in (self._voice, *self._ears.values()):
                if model.loaded:
                    await model.let_go(IDLE_SECONDS)

    async def close(self) -> None:
        await self.files.close()
        for model in (self._voice, *self._ears.values()):
            model.close()

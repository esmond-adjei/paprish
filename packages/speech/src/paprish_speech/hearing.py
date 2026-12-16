"""Text from speech: NVIDIA Parakeet TDT 0.6B, int8 ONNX."""

import os
from collections.abc import Callable
from pathlib import Path
from typing import Any, Protocol

from paprish_speech.audio import RATE, Samples
from paprish_speech.resident import Engine, Resident, session_options
from paprish_speech.vad import Utterance

# NVIDIA's model card for parakeet-tdt-0.6b-v3.
EUROPEAN = [
    "bg",
    "cs",
    "da",
    "de",
    "el",
    "en",
    "es",
    "et",
    "fi",
    "fr",
    "hr",
    "hu",
    "it",
    "lt",
    "lv",
    "mt",
    "nl",
    "pl",
    "pt",
    "ro",
    "ru",
    "sk",
    "sl",
    "sv",
    "uk",
]

# Speech runs above 10 characters a second. Far fewer means the model gave up partway.
MIN_CHARS_PER_SECOND = 4
MIN_SPEECH_TO_JUDGE = 3.0


class Listener(Engine, Protocol):
    def transcribe(self, audio: Samples) -> str: ...


class Parakeet:
    def __init__(self, folder: Path, version: str) -> None:
        self.folder = folder
        self.model = f"parakeet-tdt-0.6b-{version}"
        self._model: Any = None

    def load(self) -> None:
        import onnx_asr

        self._model = onnx_asr.load_model(
            f"nemo-{self.model}",
            self.folder,
            quantization="int8",
            sess_options=session_options(min(4, os.cpu_count() or 1)),
            providers=["CPUExecutionProvider"],
        )

    def unload(self) -> None:
        self._model = None

    def transcribe(self, audio: Samples) -> str:
        return str(self._model.recognize(audio, sample_rate=RATE)).strip()


class Ear(Resident):
    """One thread for all recordings, so jobs never compete for cores."""

    def __init__(self, engine: Listener, name: str) -> None:
        super().__init__(engine, name)
        self._transcribe: Callable[[Samples], str] = engine.transcribe

    async def transcribe(self, audio: Samples) -> str:
        return await self.run(lambda: self._transcribe(audio))

    async def finish(self, utterance: Utterance) -> str:
        """Text of a whole utterance, tried again in two parts if words are missing."""
        audio, speech = utterance.audio, utterance.speech_seconds
        text = await self.transcribe(audio)
        if speech < MIN_SPEECH_TO_JUDGE or len(text) >= speech * MIN_CHARS_PER_SECOND:
            return text
        cut = utterance.quietest(audio.size // 4, audio.size * 3 // 4)
        parts = [await self.transcribe(part) for part in (audio[:cut], audio[cut:])]
        return max(text, " ".join(filter(None, parts)), key=len)

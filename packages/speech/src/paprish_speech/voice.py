"""Speech from text: Kokoro 82M v1.0, int8 ONNX."""

import os
from pathlib import Path
from typing import Any

import numpy as np
import onnxruntime as ort  # type: ignore[import-untyped]

from paprish_speech.audio import Samples
from paprish_speech.resident import session_options

MODEL = "kokoro-82m-v1.0"
RATE = 24000
DEFAULT_VOICE = "af_heart"
# Fewer than dictation's, so reading an answer never slows it much.
THREADS = min(4, os.cpu_count() or 1)


def voices(folder: Path) -> list[str]:
    with np.load(folder / "voices-v1.0.bin") as styles:
        return sorted(styles.files)


class Kokoro:
    def __init__(self, folder: Path) -> None:
        self.folder = folder
        self._model: Any = None

    def load(self) -> None:
        from kokoro_onnx import Kokoro as Model

        path = str(self.folder / "kokoro-v1.0.int8.onnx")
        session = ort.InferenceSession(path, session_options(THREADS), providers=["CPUExecutionProvider"])
        self._model = Model.from_session(session, str(self.folder / "voices-v1.0.bin"))

    def unload(self) -> None:
        self._model = None

    def speak(self, text: str, voice: str, speed: float) -> Samples:
        samples, _ = self._model.create(text, voice=voice, speed=speed, lang="en-us")
        return np.asarray(samples, np.float32)

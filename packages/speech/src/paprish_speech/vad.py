"""Splits a stream of audio into utterances with the Silero voice detector."""

from collections import deque
from collections.abc import Callable
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from typing import Any

import numpy as np
import onnxruntime as ort  # type: ignore[import-untyped]

from paprish_speech.audio import RATE, Samples, silence
from paprish_speech.resident import session_options

WINDOW = 512
CONTEXT = 64
SPEECH_ON = 0.4
SPEECH_OFF = 0.3
PRE_ROLL = int(0.35 * RATE / WINDOW)
TAIL = int(0.3 * RATE / WINDOW)
MIN_SPEECH = 3
END_SILENCE = 0.8
MAX_UTTERANCE = 20.0
# Past this length any short pause ends an utterance, so previews stay cheap.
LONG_SECONDS = 8.0
LONG_SILENCE = 0.35
# The detector misses quiet speech the model can hear, so its copy is made louder.
TARGET_LEVEL = 0.1
MAX_GAIN = 30
LEVEL_DECAY = 0.5 ** (WINDOW / RATE / 20)  # the remembered level halves in 20 s

type Windows = np.ndarray[tuple[int, int], np.dtype[np.float32]]
type Detect = Callable[[Windows], Samples]


@cache
def _session(path: Path) -> Any:
    return ort.InferenceSession(str(path), session_options(1), providers=["CPUExecutionProvider"])


class VoiceDetector:
    """Speech probability per 32 ms window, carrying state between calls."""

    def __init__(self, model: Path) -> None:
        self._run = _session(model).run
        self._h = np.zeros((1, 1, 128), np.float32)
        self._c = np.zeros((1, 1, 128), np.float32)
        self._context = silence(CONTEXT)
        self._level = 0.0

    def _louder(self, windows: Windows) -> Windows:
        gains = np.empty((len(windows), 1), np.float32)
        for i, level in enumerate(np.sqrt((windows**2).mean(axis=1))):
            self._level = max(float(level), self._level * LEVEL_DECAY)
            gains[i] = np.clip(TARGET_LEVEL / max(self._level, 1e-9), 1, MAX_GAIN)
        return np.asarray(np.clip(windows * gains, -1, 1), np.float32)

    def __call__(self, windows: Windows) -> Samples:
        flat = np.concatenate([self._context, self._louder(windows).reshape(-1)])
        self._context = flat[-CONTEXT:]
        batch = np.lib.stride_tricks.sliding_window_view(flat, CONTEXT + WINDOW)
        probs, self._h, self._c = self._run(None, {"input": batch[::WINDOW], "h": self._h, "c": self._c})
        return np.asarray(probs, np.float32).reshape(-1)


def _quietest(probs: Samples, begin: int, end: int) -> int:
    smooth = np.convolve(probs[begin:end], np.ones(3) / 3, "valid")
    return begin + int(np.argmin(smooth)) + 2


@dataclass
class Utterance:
    audio: Samples
    start: float
    probs: Samples
    paused: bool = False

    @property
    def end(self) -> float:
        return self.start + self.audio.size / RATE

    @property
    def speech_seconds(self) -> float:
        return int((self.probs >= SPEECH_ON).sum()) * WINDOW / RATE

    def quietest(self, begin: int, end: int) -> int:
        """The best sample to cut at between two others, at least 0.1 s apart."""
        return _quietest(self.probs, begin // WINDOW, end // WINDOW) * WINDOW


class Segmenter:
    def __init__(self, detect: Detect) -> None:
        self._detect = detect
        self._rest = silence()
        self._windows: deque[Samples] = deque()
        self._probs: deque[float] = deque()
        self._seen = 0
        self._speaking = False
        self._silence = 0

    def feed(self, audio: Samples) -> list[Utterance]:
        """Adds audio and returns the utterances it completed."""
        audio = np.concatenate([self._rest, audio])
        count = audio.size // WINDOW
        self._rest = audio[count * WINDOW :]
        if not count:
            return []
        windows = audio[: count * WINDOW].reshape(-1, WINDOW)
        done = []
        for window, prob in zip(windows, self._detect(windows), strict=True):
            self._windows.append(window)
            self._probs.append(float(prob))
            self._seen += 1
            if utterance := self._step():
                done.append(utterance)
        return done

    def flush(self) -> list[Utterance]:
        """Ends the stream and returns whatever was still being said."""
        done = self.feed(silence(-self._rest.size % WINDOW))
        if self._speaking and (last := self._cut(len(self._windows), self._silence)):
            done.append(last)
        return done

    def current(self) -> Utterance | None:
        """The utterance still being said, if any."""
        if not self._speaking:
            return None
        # Trimmed as `_cut` would, so a preview made in a pause can be the final text.
        utterance = self._take(len(self._windows) - max(0, self._silence - TAIL))
        utterance.paused = self._silence >= TAIL
        return utterance

    def _step(self) -> Utterance | None:
        prob = self._probs[-1]
        if not self._speaking:
            if prob >= SPEECH_ON:
                self._speaking, self._silence = True, 0
            elif len(self._windows) > PRE_ROLL:
                self._windows.popleft()
                self._probs.popleft()
            return None
        self._silence = self._silence + 1 if prob < SPEECH_OFF else 0
        seconds = len(self._windows) * WINDOW / RATE
        needed = min(END_SILENCE, LONG_SILENCE) if seconds > LONG_SECONDS else END_SILENCE
        if self._silence * WINDOW / RATE >= needed:
            return self._cut(len(self._windows), self._silence)
        if seconds >= MAX_UTTERANCE:
            # Non-stop speech, so split where its second half is quietest.
            count = len(self._probs)
            return self._cut(_quietest(np.array(self._probs, np.float32), count // 2, count), 0)
        return None

    def _take(self, count: int) -> Utterance:
        audio = np.concatenate([self._windows[i] for i in range(count)])
        start = (self._seen - len(self._windows)) * WINDOW / RATE
        return Utterance(audio, start, np.array(self._probs, np.float32)[:count])

    def _cut(self, end: int, quiet: int) -> Utterance | None:
        speech = sum(p >= SPEECH_ON for p in list(self._probs)[:end])
        utterance = self._take(end - max(0, quiet - TAIL))
        # Trailing silence stays behind as the next utterance's pre-roll.
        for _ in range(end - min(quiet, PRE_ROLL)):
            self._windows.popleft()
            self._probs.popleft()
        self._speaking = any(p >= SPEECH_ON for p in self._probs)
        self._silence = 0
        return utterance if speech >= MIN_SPEECH else None

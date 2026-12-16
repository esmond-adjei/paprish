import asyncio
from pathlib import Path

import numpy as np

from paprish_speech.audio import RATE, PcmStream, Samples, pcm16, silence
from paprish_speech.hearing import Ear
from paprish_speech.recording import Recording
from paprish_speech.service import Speech
from paprish_speech.vad import Segmenter, Utterance, Windows


def loud(windows: Windows) -> Samples:
    return (np.abs(windows).max(axis=1) > 0.1).astype(np.float32)


def tone(seconds: float) -> Samples:
    return (0.5 * np.sin(np.arange(round(seconds * RATE)) / 8)).astype(np.float32)


SPOKEN = np.concatenate([silence(RATE), tone(2), silence(RATE * 2), tone(1), silence(RATE)])


class Seconds:
    """Hears how long it was spoken to."""

    def __init__(self) -> None:
        self.loads = 0

    def load(self) -> None:
        self.loads += 1

    def unload(self) -> None:
        pass

    def transcribe(self, audio: Samples) -> str:
        return f"{round(audio.size / RATE)} whole seconds."


def test_speech_is_split_at_pauses() -> None:
    segmenter = Segmenter(loud)
    said: list[Utterance] = []
    for i in range(0, SPOKEN.size, 1600):
        said += segmenter.feed(SPOKEN[i : i + 1600])
    said += segmenter.flush()
    assert [round(u.speech_seconds) for u in said] == [2, 1]
    assert said[0].end <= said[1].start


def test_silence_holds_nothing() -> None:
    segmenter = Segmenter(loud)
    assert segmenter.feed(silence(RATE * 5)) == []
    assert segmenter.flush() == []


async def test_a_recording_settles_each_stretch_and_then_the_whole_text() -> None:
    sent: list[dict[str, object]] = []

    async def send(message: dict[str, object]) -> None:
        sent.append(message)

    ear = Ear(Seconds(), "test")
    recording = Recording(ear, loud, send, PcmStream("pcm_s16le", RATE))
    sound = pcm16(SPOKEN)
    for i in range(0, len(sound), 3200):
        await recording.feed(sound[i : i + 3200])
        await asyncio.sleep(0)
    await recording.finish()
    finals = [m for m in sent if m["type"] == "final"]
    assert len(finals) == 2
    assert finals[-1]["text"] == recording.text
    assert recording.text.count("seconds") == 2


async def test_a_model_let_go_loads_again_when_needed() -> None:
    engine = Seconds()
    ear = Ear(engine, "test")
    await ear.transcribe(tone(1))
    await ear.let_go(idle_seconds=60)
    assert ear.loaded
    await ear.let_go()
    assert not ear.loaded
    await ear.transcribe(tone(1))
    assert engine.loads == 2


def test_any_microphone_rate_becomes_the_models() -> None:
    stream = PcmStream("pcm_s16le", 48000)
    heard = sum(stream.feed(pcm16(tone(3))[i : i + 9600]).size for i in range(0, 3 * RATE * 2, 9600))
    assert abs(heard + stream.flush().size - RATE) < 10


async def test_the_wider_dictation_wins_when_both_are_here(tmp_path: Path) -> None:
    speech = Speech(tmp_path)
    assert (speech.dictation, speech.languages, speech.voices) == (None, [], [])
    for part in ("dictation", "dictation-europe"):
        spec = speech.files.parts[part]
        speech.files.folder(part).mkdir(parents=True)
        for f in spec.files:
            (speech.files.folder(part) / f.name).touch()
    assert speech.dictation == "dictation-europe"
    await speech.remove("dictation-europe")
    assert speech.languages == ["en"]
    await speech.close()

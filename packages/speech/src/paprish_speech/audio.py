"""Sound in and out: what the microphone sends becomes mono 16 kHz float32, and speech becomes 16-bit PCM."""

import io
import wave

import numpy as np
import soxr

RATE = 16000
FORMATS = {"pcm_f32le": ("<f4", 1.0), "pcm_s16le": ("<i2", 32768.0)}

type Samples = np.ndarray[tuple[int], np.dtype[np.float32]]


def silence(count: int = 0) -> Samples:
    return np.zeros(count, np.float32)


class PcmStream:
    """Turns raw PCM frames at the sender's rate into model audio, frame by frame."""

    def __init__(self, fmt: object = "pcm_f32le", rate: object = RATE) -> None:
        if not isinstance(fmt, str) or fmt not in FORMATS:
            raise ValueError(f"format must be one of {', '.join(FORMATS)}")
        if not isinstance(rate, int) or not 8000 <= rate <= 192000:
            raise ValueError("sample_rate must be between 8000 and 192000")
        self._dtype, self._scale = FORMATS[fmt]
        self._resampler = None if rate == RATE else soxr.ResampleStream(rate, RATE, 1, "float32")

    def feed(self, data: bytes) -> Samples:
        if len(data) % np.dtype(self._dtype).itemsize:
            raise ValueError("audio frame holds a partial sample")
        samples = np.frombuffer(data, self._dtype).astype(np.float32) / self._scale
        # One NaN would poison the voice detector's state for the whole recording.
        samples = np.clip(np.nan_to_num(samples, nan=0.0, posinf=1.0, neginf=-1.0), -1.0, 1.0).astype(np.float32)
        return np.asarray(self._resampler.resample_chunk(samples), np.float32) if self._resampler else samples

    def flush(self) -> Samples:
        if self._resampler is None:
            return silence()
        return np.asarray(self._resampler.resample_chunk(silence(), last=True), np.float32)


def pcm16(samples: Samples) -> bytes:
    return (np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes()


def wav(samples: Samples, rate: int) -> bytes:
    out = io.BytesIO()
    with wave.open(out, "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(rate)
        f.writeframes(pcm16(samples))
    return out.getvalue()

"""The model files behind each part of speech: where they come from, and downloading them."""

import asyncio
import hashlib
import shutil
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

import httpx2
import structlog

log = structlog.get_logger()

PartId = Literal["voice", "dictation", "dictation-europe"]


@dataclass(frozen=True)
class File:
    name: str
    url: str
    size: int
    sha256: str


@dataclass(frozen=True)
class Part:
    id: PartId
    files: tuple[File, ...]

    @property
    def size(self) -> int:
        return sum(f.size for f in self.files)


KOKORO = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"
# Commits of istupakov's int8 ONNX exports, so a new upload never changes what people get.
PARAKEET = "https://huggingface.co/istupakov/parakeet-tdt-0.6b-{version}-onnx/resolve/{commit}"
V2 = PARAKEET.format(version="v2", commit="41d4fb3bd557d47b9d48e0af8160f2fe7d3c05b9")
V3 = PARAKEET.format(version="v3", commit="12905fe4f1766394867ef901b8ef4673a1f4fe2b")
DETECTOR = File(
    "silero_vad_v6.onnx",
    "https://raw.githubusercontent.com/SYSTRAN/faster-whisper/v1.2.1/faster_whisper/assets/silero_vad_v6.onnx",
    1_245_151,
    "4cbf549b8326f60f80f2536d9eefeb450a9abe83365a098031c89719f1be17d2",
)
CONFIG = "eaab520009b972fb278a2ecdadb80661031aac7d14cda8b23b6a89eefe1ddd1c"

PARTS: dict[PartId, Part] = {
    p.id: p
    for p in (
        Part(
            "voice",
            (
                File(
                    "kokoro-v1.0.int8.onnx",
                    f"{KOKORO}/kokoro-v1.0.int8.onnx",
                    92_361_271,
                    "6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb",
                ),
                File(
                    "voices-v1.0.bin",
                    f"{KOKORO}/voices-v1.0.bin",
                    28_214_398,
                    "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
                ),
            ),
        ),
        Part(
            "dictation",
            (
                DETECTOR,
                File("config.json", f"{V2}/config.json", 221, CONFIG),
                File(
                    "vocab.txt",
                    f"{V2}/vocab.txt",
                    9_384,
                    "ec182b70dd42113aff6c5372c75cac58c952443eb22322f57bbd7f53977d497d",
                ),
                File(
                    "decoder_joint-model.int8.onnx",
                    f"{V2}/decoder_joint-model.int8.onnx",
                    16_218_774,
                    "17de74bc12c87e81556d22d811a836cdab8ff271ea4aedb66c8122422e692804",
                ),
                File(
                    "encoder-model.int8.onnx",
                    f"{V2}/encoder-model.int8.onnx",
                    636_386_400,
                    "cae99be49f7c3534ca5325aa268a824cea7892041683d52e2827d6797b1da93f",
                ),
            ),
        ),
        Part(
            "dictation-europe",
            (
                DETECTOR,
                File("config.json", f"{V3}/config.json", 221, CONFIG),
                File(
                    "vocab.txt",
                    f"{V3}/vocab.txt",
                    93_939,
                    "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d",
                ),
                File(
                    "decoder_joint-model.int8.onnx",
                    f"{V3}/decoder_joint-model.int8.onnx",
                    30_045_854,
                    "f47653b884df8e3ff8fb8153140398c2e3cbc76ef90d1265e2051041e6822c2c",
                ),
                File(
                    "encoder-model.int8.onnx",
                    f"{V3}/encoder-model.int8.onnx",
                    636_386_400,
                    "e8d4ad9e39f32d3fa75d7b688bd125fb9e4e471f84ef633254d8407982c80642",
                ),
            ),
        ),
    )
}


@dataclass(frozen=True)
class PartStatus:
    id: PartId
    size: int
    done: int
    state: Literal["absent", "downloading", "ready"]
    error: str | None = None


class DownloadError(Exception):
    pass


def _digest(path: Path) -> str:
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def _client() -> httpx2.AsyncClient:
    return httpx2.AsyncClient(follow_redirects=True, timeout=60)


class Files:
    """Each part in its own folder. A file gets its real name only once its checksum is right."""

    def __init__(
        self,
        root: Path,
        parts: dict[PartId, Part] = PARTS,
        client: Callable[[], httpx2.AsyncClient] = _client,
    ) -> None:
        self.root = root
        self.parts = parts
        self._client = client
        self._tasks: dict[PartId, asyncio.Task[None]] = {}
        self._errors: dict[PartId, str] = {}

    def folder(self, part: PartId) -> Path:
        return self.root / part

    def ready(self, part: PartId) -> bool:
        return all((self.folder(part) / f.name).is_file() for f in self.parts[part].files)

    def status(self, part: PartId) -> PartStatus:
        spec = self.parts[part]
        if self.ready(part):
            return PartStatus(part, spec.size, spec.size, "ready")
        done = sum(self._have(part, f) for f in spec.files)
        if part in self._tasks:
            return PartStatus(part, spec.size, done, "downloading")
        return PartStatus(part, spec.size, done, "absent", self._errors.get(part))

    def start(self, part: PartId) -> None:
        if part in self._tasks or self.ready(part):
            return
        self._errors.pop(part, None)
        task = asyncio.create_task(self._download(part))
        self._tasks[part] = task
        task.add_done_callback(lambda _: self._tasks.pop(part, None))

    async def stop(self, part: PartId) -> None:
        """Ends a download. What has arrived is kept, so starting again carries on from there."""
        if task := self._tasks.get(part):
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    async def remove(self, part: PartId) -> None:
        await self.stop(part)
        self._errors.pop(part, None)
        await asyncio.to_thread(shutil.rmtree, self.folder(part), ignore_errors=True)

    async def close(self) -> None:
        for part in list(self._tasks):
            await self.stop(part)

    def _part_file(self, part: PartId, file: File) -> Path:
        return self.folder(part) / f"{file.name}.part"

    def _have(self, part: PartId, file: File) -> int:
        if (self.folder(part) / file.name).is_file():
            return file.size
        partial = self._part_file(part, file)
        return partial.stat().st_size if partial.is_file() else 0

    async def _download(self, part: PartId) -> None:
        try:
            self.folder(part).mkdir(parents=True, exist_ok=True)
            missing = [f for f in self.parts[part].files if not (self.folder(part) / f.name).is_file()]
            needed = sum(f.size - self._have(part, f) for f in missing)
            if shutil.disk_usage(self.root).free < needed * 1.05:
                raise DownloadError(f"Not enough disk space: it needs {needed / 1e6:.0f} MB.")
            async with self._client() as client:
                for file in missing:
                    await self._fetch(client, part, file)
        except DownloadError as exc:
            self._errors[part] = str(exc)
        except httpx2.HTTPStatusError as exc:
            log.warning("speech download failed", part=part, error=repr(exc))
            self._errors[part] = "The download source isn't answering as expected. Update Paprish, or try again later."
        except httpx2.HTTPError as exc:
            log.warning("speech download failed", part=part, error=repr(exc))
            self._errors[part] = "The download stopped. Check your connection and try again."
        except OSError as exc:
            log.warning("speech download failed", part=part, error=repr(exc))
            self._errors[part] = f"Couldn't save the files: {exc.strerror or exc}."

    async def _fetch(self, client: httpx2.AsyncClient, part: PartId, file: File) -> None:
        partial = self._part_file(part, file)
        have = self._have(part, file)
        if have < file.size:
            headers = {"Range": f"bytes={have}-"} if have else {}
            async with client.stream("GET", file.url, headers=headers) as response:
                response.raise_for_status()
                # A server that ignores the range sends the file from its start.
                with partial.open("ab" if response.status_code == httpx2.codes.PARTIAL_CONTENT else "wb") as out:
                    async for chunk in response.aiter_bytes(1 << 20):
                        out.write(chunk)
        if await asyncio.to_thread(_digest, partial) != file.sha256:
            partial.unlink()
            raise DownloadError("A downloaded file was damaged, so it was thrown away. Try again.")
        partial.replace(self.folder(part) / file.name)

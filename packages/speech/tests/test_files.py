import asyncio
import hashlib
from collections.abc import Callable
from pathlib import Path

import httpx2
import pytest

from paprish_speech.files import PARTS, File, Files, Part, PartId

BODY = bytes(range(256)) * 40


def part(body: bytes = BODY) -> dict[PartId, Part]:
    digest = hashlib.sha256(body).hexdigest()
    return {"voice": Part("voice", (File("model.onnx", "https://models.test/model.onnx", len(body), digest),))}


def files(root: Path, answer: Callable[[httpx2.Request], httpx2.Response]) -> Files:
    return Files(root, part(), lambda: httpx2.AsyncClient(transport=httpx2.MockTransport(answer)))


async def settled(f: Files) -> None:
    if task := f._tasks.get("voice"):
        await asyncio.wait_for(task, 5)


async def test_a_download_ends_ready_and_removal_takes_it_away(tmp_path: Path) -> None:
    f = files(tmp_path, lambda _: httpx2.Response(200, content=BODY))
    assert f.status("voice").state == "absent"
    f.start("voice")
    assert f.status("voice").state == "downloading"
    await settled(f)
    assert f.status("voice").state == "ready"
    assert (tmp_path / "voice/model.onnx").read_bytes() == BODY
    await f.remove("voice")
    assert f.status("voice").done == 0


async def test_starting_again_carries_on_from_what_arrived(tmp_path: Path) -> None:
    asked: list[str | None] = []

    def answer(request: httpx2.Request) -> httpx2.Response:
        asked.append(request.headers.get("range"))
        return httpx2.Response(206, content=BODY[1000:])

    (tmp_path / "voice").mkdir()
    (tmp_path / "voice/model.onnx.part").write_bytes(BODY[:1000])
    f = files(tmp_path, answer)
    assert f.status("voice").done == 1000
    f.start("voice")
    await settled(f)
    assert asked == ["bytes=1000-"]
    assert (tmp_path / "voice/model.onnx").read_bytes() == BODY


async def test_a_server_without_ranges_sends_the_file_from_its_start(tmp_path: Path) -> None:
    (tmp_path / "voice").mkdir()
    (tmp_path / "voice/model.onnx.part").write_bytes(BODY[:1000])
    f = files(tmp_path, lambda _: httpx2.Response(200, content=BODY))
    f.start("voice")
    await settled(f)
    assert f.status("voice").state == "ready"


async def test_a_damaged_file_is_never_kept(tmp_path: Path) -> None:
    f = files(tmp_path, lambda _: httpx2.Response(200, content=BODY[::-1]))
    f.start("voice")
    await settled(f)
    status = f.status("voice")
    assert (status.state, status.done) == ("absent", 0)
    assert "damaged" in (status.error or "")


async def test_a_lost_connection_is_explained(tmp_path: Path) -> None:
    def answer(request: httpx2.Request) -> httpx2.Response:
        raise httpx2.ConnectError("no route", request=request)

    f = files(tmp_path, answer)
    f.start("voice")
    await settled(f)
    assert "connection" in (f.status("voice").error or "")


async def test_a_moved_file_does_not_blame_the_connection(tmp_path: Path) -> None:
    f = files(tmp_path, lambda _: httpx2.Response(404))
    f.start("voice")
    await settled(f)
    error = f.status("voice").error or ""
    assert "Update Paprish" in error
    assert "connection" not in error


async def test_stopping_ends_the_download(tmp_path: Path) -> None:
    async def answer(_: httpx2.Request) -> httpx2.Response:
        await asyncio.sleep(60)
        return httpx2.Response(200)

    f = Files(tmp_path, part(), lambda: httpx2.AsyncClient(transport=httpx2.MockTransport(answer)))
    f.start("voice")
    await asyncio.sleep(0.05)
    await f.stop("voice")
    status = f.status("voice")
    assert (status.state, status.error) == ("absent", None)


@pytest.mark.parametrize("spec", PARTS.values(), ids=lambda p: p.id)
def test_every_model_is_pinned(spec: Part) -> None:
    for f in spec.files:
        assert f.url.startswith("https://")
        assert "/main/" not in f.url
        assert len(f.sha256) == 64

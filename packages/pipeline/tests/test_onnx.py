import hashlib
from pathlib import Path
from typing import Any

import httpx2
import pytest

from paprish_pipeline.onnx import fetch


def test_a_damaged_download_is_not_kept(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    client = httpx2.Client(transport=httpx2.MockTransport(lambda _: httpx2.Response(200, content=b"a model")))

    def stream(method: str, url: str, **_: Any) -> Any:
        return client.stream(method, url)

    monkeypatch.setattr(httpx2, "stream", stream)
    target = tmp_path / "models" / "m.onnx"
    with pytest.raises(OSError, match="damaged"):
        fetch("https://example.org/m.onnx", target, hashlib.sha256(b"another").hexdigest())
    assert not list(target.parent.iterdir())
    fetch("https://example.org/m.onnx", target, hashlib.sha256(b"a model").hexdigest())
    assert target.read_bytes() == b"a model"

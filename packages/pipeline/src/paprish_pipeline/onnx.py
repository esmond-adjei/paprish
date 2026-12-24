"""The local ONNX models: downloading their files, and settings that leave the machine usable while they work."""

import hashlib
import os
from pathlib import Path

import httpx2
import onnxruntime as ort  # type: ignore[import-untyped]


def options(share: float) -> ort.SessionOptions:
    """At most `share` of the CPU cores, and idle threads sleep instead of spinning."""
    opts = ort.SessionOptions()
    opts.log_severity_level = 3
    opts.intra_op_num_threads = max(1, int((os.cpu_count() or 2) * share))
    opts.inter_op_num_threads = 1
    opts.add_session_config_entry("session.intra_op.allow_spinning", "0")
    return opts


def fetch(url: str, target: Path, sha256: str) -> None:
    """Downloads a file unless it is there, and keeps it only if it is the one the checksum names."""
    if target.exists():
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(".part")
    digest = hashlib.sha256()
    with httpx2.stream("GET", url, follow_redirects=True, timeout=60) as response, partial.open("wb") as out:
        response.raise_for_status()
        for chunk in response.iter_bytes(1 << 20):
            digest.update(chunk)
            out.write(chunk)
    if digest.hexdigest() != sha256:
        partial.unlink()
        raise OSError(f"The download of {target.name} was damaged. Try again.")
    partial.replace(target)

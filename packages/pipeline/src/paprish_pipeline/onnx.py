"""Settings for the local ONNX models, so they leave the machine usable while they work."""

import os

import onnxruntime as ort  # type: ignore[import-untyped]


def options(share: float) -> ort.SessionOptions:
    """At most `share` of the CPU cores, and idle threads sleep instead of spinning."""
    opts = ort.SessionOptions()
    opts.log_severity_level = 3
    opts.intra_op_num_threads = max(1, int((os.cpu_count() or 2) * share))
    opts.inter_op_num_threads = 1
    opts.add_session_config_entry("session.intra_op.allow_spinning", "0")
    return opts

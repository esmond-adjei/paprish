"""A model kept in memory while it is used, and let go after a quiet spell."""

import asyncio
import ctypes
import gc
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from contextlib import suppress
from typing import Protocol

import onnxruntime as ort  # type: ignore[import-untyped]
import structlog

log = structlog.get_logger()


class Engine(Protocol):
    def load(self) -> None: ...

    def unload(self) -> None: ...


def session_options(threads: int) -> ort.SessionOptions:
    options = ort.SessionOptions()
    options.intra_op_num_threads = threads
    options.log_severity_level = 3
    # Idle threads sleep instead of spinning between jobs.
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")
    return options


def _give_back_memory() -> None:
    gc.collect()
    # glibc keeps freed model memory for reuse unless told to return it; other systems lack the call.
    with suppress(OSError, AttributeError):
        ctypes.CDLL("libc.so.6").malloc_trim(0)


class Resident:
    """Runs every job on one worker thread, loading the model whenever it is not in memory."""

    def __init__(self, engine: Engine, name: str) -> None:
        self.engine = engine
        self.name = name
        self.loaded = False
        self._pool = ThreadPoolExecutor(1, name)
        self._used = time.monotonic()

    def _load(self) -> None:
        if not self.loaded:
            started = time.monotonic()
            self.engine.load()
            self.loaded = True
            log.info("speech model loaded", model=self.name, seconds=round(time.monotonic() - started, 1))

    def _job[T](self, job: Callable[[], T]) -> T:
        self._load()
        try:
            return job()
        finally:
            self._used = time.monotonic()

    async def run[T](self, job: Callable[[], T]) -> T:
        return await asyncio.get_running_loop().run_in_executor(self._pool, self._job, job)

    def wake(self) -> None:
        """Starts loading now, for jobs that are about to come."""
        self._pool.submit(self._job, lambda: None)

    def _unload(self, idle_seconds: float) -> None:
        if self.loaded and time.monotonic() - self._used >= idle_seconds:
            self.engine.unload()
            self.loaded = False
            _give_back_memory()
            log.info("speech model let go", model=self.name)

    async def let_go(self, idle_seconds: float = 0) -> None:
        # On the worker, so the model is never pulled from under a job.
        await asyncio.get_running_loop().run_in_executor(self._pool, self._unload, idle_seconds)

    def close(self) -> None:
        self._pool.shutdown(wait=False, cancel_futures=True)

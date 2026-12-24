"""Slow work shared by everyone who asks for it while it runs."""

import asyncio
from collections.abc import Callable, Coroutine, Hashable
from typing import Any


class StoppedError(RuntimeError):
    """The work was stopped for everyone waiting on it."""


class Runs[K: Hashable, T]:
    def __init__(self) -> None:
        self._tasks: dict[K, asyncio.Task[T]] = {}

    def start(self, key: K, make: Callable[[], Coroutine[Any, Any, T]]) -> asyncio.Task[T]:
        """The run under way for this key, or a new one."""
        task = self._tasks.get(key)
        if task is None or task.done() or task.cancelling():
            task = asyncio.create_task(make())
            self._tasks[key] = task
            task.add_done_callback(lambda done: self._forget(key, done))
        return task

    def _forget(self, key: K, task: asyncio.Task[T]) -> None:
        if self._tasks.get(key) is task:
            del self._tasks[key]

    async def run(self, key: K, make: Callable[[], Coroutine[Any, Any, T]]) -> T:
        """Waits for the run; a caller who leaves does not stop it for the others."""
        task = self.start(key, make)
        try:
            return await asyncio.shield(task)
        except asyncio.CancelledError:
            waiter = asyncio.current_task()
            if task.cancelled() and not (waiter and waiter.cancelling()):
                raise StoppedError from None
            raise

    async def cancel(self, which: Callable[[K], bool] = lambda _: True) -> None:
        tasks = [task for key, task in self._tasks.items() if which(key)]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

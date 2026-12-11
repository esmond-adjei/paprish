import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field
from enum import StrEnum
from functools import partial
from uuid import uuid4

import structlog

log = structlog.get_logger()


class JobStatus(StrEnum):
    RUNNING = "running"
    DONE = "done"
    FAILED = "failed"


@dataclass(frozen=True)
class Progress:
    stage: str
    percent: float
    message: str = ""


@dataclass
class Job:
    id: str
    status: JobStatus = JobStatus.RUNNING
    events: list[Progress] = field(default_factory=list)
    error: str | None = None
    changed: asyncio.Condition = field(default_factory=asyncio.Condition, repr=False)

    @property
    def finished(self) -> bool:
        return self.status is not JobStatus.RUNNING


def _has_news(job: Job, seen: int) -> bool:
    return len(job.events) > seen or job.finished


Report = Callable[[str, float, str], Awaitable[None]]
JobFn = Callable[[Report], Awaitable[None]]


class JobRunner:
    """Runs pipeline jobs as tasks in the API's event loop; one local user needs no queue."""

    def __init__(self) -> None:
        self._jobs: dict[str, Job] = {}
        self._tasks: dict[str, asyncio.Task[None]] = {}

    def start(self, fn: JobFn) -> Job:
        job = Job(id=uuid4().hex)
        self._jobs[job.id] = job
        task = asyncio.create_task(self._run(job, fn))
        self._tasks[job.id] = task
        task.add_done_callback(lambda _: self._tasks.pop(job.id, None))
        return job

    def get(self, job_id: str) -> Job:
        return self._jobs[job_id]

    async def _run(self, job: Job, fn: JobFn) -> None:
        async def report(stage: str, percent: float, message: str = "") -> None:
            async with job.changed:
                job.events.append(Progress(stage, percent, message))
                job.changed.notify_all()

        status, error = JobStatus.DONE, None
        try:
            await fn(report)
        except asyncio.CancelledError:
            status, error = JobStatus.FAILED, "cancelled"
            raise
        except Exception as exc:
            log.exception("job failed", job_id=job.id)
            status, error = JobStatus.FAILED, str(exc)
        finally:
            async with job.changed:
                job.status, job.error = status, error
                job.changed.notify_all()

    async def events(self, job_id: str) -> AsyncIterator[Progress]:
        """Replays past events, then follows live ones until the job finishes."""
        job = self._jobs[job_id]
        seen = 0
        while True:
            async with job.changed:
                await job.changed.wait_for(partial(_has_news, job, seen))
                pending = job.events[seen:]
                done = job.finished
            for event in pending:
                yield event
            seen += len(pending)
            if done and seen == len(job.events):
                return

    async def cancel(self, job_id: str) -> None:
        task = self._tasks.get(job_id)
        if task:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    async def shutdown(self) -> None:
        tasks = list(self._tasks.values())
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

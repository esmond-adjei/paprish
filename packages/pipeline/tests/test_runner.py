import asyncio

import pytest

from paprish_pipeline import JobRunner, JobStatus, Progress, Report


async def test_job_reports_progress_and_finishes() -> None:
    runner = JobRunner()

    async def work(report: Report) -> None:
        await report("parse", 0.5, "reading pages")
        await report("parse", 1.0, "")

    job = runner.start(work)
    events = [e async for e in runner.events(job.id)]
    assert events == [Progress("parse", 0.5, "reading pages"), Progress("parse", 1.0, "")]
    assert job.status is JobStatus.DONE


async def test_late_subscriber_gets_replay() -> None:
    runner = JobRunner()

    async def work(report: Report) -> None:
        await report("fetch", 1.0, "")

    job = runner.start(work)
    await asyncio.sleep(0)
    await asyncio.sleep(0)
    assert job.finished
    assert [e.stage async for e in runner.events(job.id)] == ["fetch"]


async def test_live_subscriber_follows_events() -> None:
    runner = JobRunner()
    gate = asyncio.Event()

    async def work(report: Report) -> None:
        await report("a", 0.1, "")
        await gate.wait()
        await report("b", 1.0, "")

    job = runner.start(work)
    seen: list[str] = []

    async def follow() -> None:
        async for e in runner.events(job.id):
            seen.append(e.stage)
            if e.stage == "a":
                gate.set()

    await asyncio.wait_for(follow(), timeout=2)
    assert seen == ["a", "b"]


async def test_failure_is_recorded() -> None:
    runner = JobRunner()

    async def work(report: Report) -> None:
        await report("extract", 0.2, "")
        raise RuntimeError("model unreachable")

    job = runner.start(work)
    assert [e.stage async for e in runner.events(job.id)] == ["extract"]
    assert job.status is JobStatus.FAILED
    assert job.error == "model unreachable"


async def test_shutdown_cancels_running_jobs() -> None:
    runner = JobRunner()

    async def work(report: Report) -> None:
        await asyncio.sleep(60)

    job = runner.start(work)
    await asyncio.sleep(0)
    await runner.shutdown()
    assert job.status is JobStatus.FAILED
    assert job.error == "cancelled"


def test_unknown_job() -> None:
    with pytest.raises(KeyError):
        JobRunner().get("missing")


async def test_cancel_stops_one_job() -> None:
    runner = JobRunner()

    async def work(report: Report) -> None:
        await asyncio.sleep(60)

    first, second = runner.start(work), runner.start(work)
    await asyncio.sleep(0)
    await runner.cancel(first.id)
    await runner.cancel("unknown")
    assert first.status is JobStatus.FAILED
    assert not second.finished
    await runner.shutdown()

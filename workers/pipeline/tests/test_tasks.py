from paprish_pipeline.broker import broker
from paprish_pipeline.tasks import ping


async def test_ping_runs_through_broker() -> None:
    await broker.startup()
    try:
        task = await ping.kiq()
        result = await task.wait_result(timeout=5)
        assert result.return_value == "pong (schema 2.0)"
    finally:
        await broker.shutdown()

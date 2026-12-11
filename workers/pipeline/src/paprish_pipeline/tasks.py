from papergraph import SCHEMA_VERSION
from paprish_pipeline.broker import broker


@broker.task
async def ping() -> str:
    """Smoke test that the worker is wired to the queue."""
    return f"pong (schema {SCHEMA_VERSION})"

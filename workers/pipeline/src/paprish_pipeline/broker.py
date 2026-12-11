import os

from pydantic_settings import BaseSettings, SettingsConfigDict
from taskiq import AsyncBroker, InMemoryBroker
from taskiq_redis import RedisAsyncResultBackend, RedisStreamBroker


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="PAPRISH_", env_file=".env", extra="ignore")

    valkey_url: str = "redis://localhost:6379/0"


def _make_broker() -> AsyncBroker:
    # Tests run tasks inline with no Valkey.
    if os.environ.get("PAPRISH_ENV") == "test":
        return InMemoryBroker()
    url = Settings().valkey_url
    return RedisStreamBroker(url).with_result_backend(RedisAsyncResultBackend(url, result_ex_time=3600))


broker = _make_broker()

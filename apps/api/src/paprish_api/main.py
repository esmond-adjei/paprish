from typing import Annotated, Literal

import asyncpg
import structlog
from fastapi import Depends, FastAPI, Response, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from redis.asyncio import Redis

from paprish_api.settings import Settings, get_settings
from paprish_llm import Effort, ModelSelector, Stage

log = structlog.get_logger()

CheckStatus = Literal["ok", "down"]


class Health(BaseModel):
    status: Literal["ok"]


class Readiness(BaseModel):
    status: CheckStatus
    postgres: CheckStatus
    valkey: CheckStatus


async def _postgres_ok(url: str) -> bool:
    try:
        conn = await asyncpg.connect(url, timeout=2)
        try:
            await conn.fetchval("select 1")
        finally:
            await conn.close()
    except Exception as exc:
        log.warning("postgres check failed", error=str(exc))
        return False
    return True


async def _valkey_ok(url: str) -> bool:
    client = Redis.from_url(url, socket_connect_timeout=2)
    try:
        return bool(await client.ping())
    except Exception as exc:
        log.warning("valkey check failed", error=str(exc))
        return False
    finally:
        await client.aclose()


class ProviderOut(BaseModel):
    name: str
    kind: str
    base_url: str | None
    configured: bool


class StageOut(BaseModel):
    stage: Stage
    model: str
    effort: Effort


class ModelsOut(BaseModel):
    providers: list[ProviderOut]
    stages: list[StageOut]


def get_selector() -> ModelSelector:
    return ModelSelector()


def create_app() -> FastAPI:
    app = FastAPI(title="Paprish API", version="0.1.0")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=get_settings().cors_origins,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/healthz", tags=["ops"])
    async def healthz() -> Health:
        return Health(status="ok")

    @app.get("/readyz", tags=["ops"], responses={503: {"model": Readiness}})
    async def readyz(response: Response, settings: Annotated[Settings, Depends(get_settings)]) -> Readiness:
        pg = await _postgres_ok(settings.database_url)
        vk = await _valkey_ok(settings.valkey_url)
        ok = pg and vk
        if not ok:
            response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return Readiness(
            status="ok" if ok else "down",
            postgres="ok" if pg else "down",
            valkey="ok" if vk else "down",
        )

    @app.get("/llm/models", tags=["llm"])
    async def llm_models(selector: Annotated[ModelSelector, Depends(get_selector)]) -> ModelsOut:
        providers, stages = selector.describe()
        return ModelsOut(
            providers=[ProviderOut(**vars(p)) for p in providers],
            stages=[StageOut(stage=s.stage, model=str(s.ref), effort=s.effort) for s in stages.values()],
        )

    return app


app = create_app()

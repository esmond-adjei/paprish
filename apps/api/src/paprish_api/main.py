from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated, Literal

import asyncpg
import structlog
from fastapi import Depends, FastAPI, Response, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from paprish_api.settings import Settings, get_settings
from paprish_llm import Effort, ModelSelector, Stage
from paprish_pipeline import JobRunner

log = structlog.get_logger()

CheckStatus = Literal["ok", "down"]


class Health(BaseModel):
    status: Literal["ok"]


class Readiness(BaseModel):
    status: CheckStatus
    postgres: CheckStatus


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


def get_selector() -> ModelSelector:
    return ModelSelector()


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    get_settings().data_dir.mkdir(parents=True, exist_ok=True)
    app.state.jobs = JobRunner()
    yield
    await app.state.jobs.shutdown()


def create_app() -> FastAPI:
    app = FastAPI(title="Paprish API", version="0.1.0", lifespan=lifespan)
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
        if not pg:
            response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return Readiness(status="ok" if pg else "down", postgres="ok" if pg else "down")

    @app.get("/llm/models", tags=["llm"])
    async def llm_models(selector: Annotated[ModelSelector, Depends(get_selector)]) -> ModelsOut:
        providers, stages = selector.describe()
        return ModelsOut(
            providers=[ProviderOut(**vars(p)) for p in providers],
            stages=[StageOut(stage=s.stage, model=str(s.ref), effort=s.effort) for s in stages.values()],
        )

    return app


app = create_app()

"""Liveness, readiness, and which model each stage uses."""

import asyncio
from typing import Annotated, Literal

import structlog
from fastapi import APIRouter, Depends, Response, status
from pydantic import BaseModel
from sqlalchemy import text

from paprish_api.config import Settings, get_settings
from paprish_api.db import create_engine
from paprish_llm import Effort, ModelSelector, Stage

log = structlog.get_logger()

router = APIRouter()

CheckStatus = Literal["ok", "down"]


class Health(BaseModel):
    status: Literal["ok"]


class Readiness(BaseModel):
    status: CheckStatus
    database: CheckStatus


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


async def database_ok(url: str) -> bool:
    engine = create_engine(url)
    try:
        async with asyncio.timeout(3), engine.connect() as conn:
            await conn.execute(text("select 1"))
    except Exception as exc:
        log.warning("database check failed", error=str(exc))
        return False
    finally:
        await engine.dispose()
    return True


def get_selector() -> ModelSelector:
    return ModelSelector()


@router.get("/healthz", tags=["ops"])
async def healthz() -> Health:
    return Health(status="ok")


@router.get("/readyz", tags=["ops"], responses={503: {"model": Readiness}})
async def readyz(response: Response, settings: Annotated[Settings, Depends(get_settings)]) -> Readiness:
    ok = await database_ok(settings.database_url)
    if not ok:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    return Readiness(status="ok" if ok else "down", database="ok" if ok else "down")


@router.get("/llm/models", tags=["llm"])
async def llm_models(selector: Annotated[ModelSelector, Depends(get_selector)]) -> ModelsOut:
    providers, stages = selector.describe()
    return ModelsOut(
        providers=[ProviderOut(**vars(p)) for p in providers],
        stages=[StageOut(stage=s.stage, model=str(s.ref), effort=s.effort) for s in stages.values()],
    )

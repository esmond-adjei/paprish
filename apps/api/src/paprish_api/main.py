import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress
from typing import Annotated, Literal

import asyncpg
import structlog
from fastapi import Depends, FastAPI, Response, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from paprish_api import chat as chat_routes
from paprish_api import folders as folder_routes
from paprish_api import status as status_routes
from paprish_api import store
from paprish_api import zotero as zotero_routes
from paprish_api.library import Library
from paprish_api.routes import router
from paprish_api.settings import Settings, get_settings
from paprish_llm import Effort, ModelSelector, Stage
from paprish_pipeline import JobRunner

log = structlog.get_logger()

RETRY_SECONDS = 3.0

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
    settings = get_settings()
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    app.state.jobs = JobRunner()
    app.state.library = None
    pools: list[store.Pool] = []

    async def open_library() -> None:
        pool = await store.connect(settings.database_url)
        pools.append(pool)
        library = Library(store.Store(pool, settings.data_dir), app.state.jobs, settings.grobid_url)
        await library.restore_settings()
        await library.resume_interrupted()
        await library.seed_sample(settings.data_dir)
        app.state.library = library

    async def keep_trying() -> None:
        while app.state.library is None:
            await asyncio.sleep(RETRY_SECONDS)
            with suppress(OSError, asyncpg.PostgresError):
                await open_library()

    waiting: asyncio.Task[None] | None = None
    try:
        await open_library()
    except (OSError, asyncpg.PostgresError) as exc:
        log.warning("postgres unavailable, retrying in the background", error=str(exc))
        waiting = asyncio.create_task(keep_trying())
    yield
    if waiting:
        waiting.cancel()
        await asyncio.gather(waiting, return_exceptions=True)
    if app.state.library:
        await app.state.library.shutdown()
    await app.state.jobs.shutdown()
    for pool in pools:
        await pool.close()


def create_app() -> FastAPI:
    app = FastAPI(title="Paprish API", version="0.1.0", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=get_settings().cors_origins,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(router)
    app.include_router(status_routes.router)
    app.include_router(zotero_routes.router)
    app.include_router(folder_routes.router)
    app.include_router(chat_routes.router)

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

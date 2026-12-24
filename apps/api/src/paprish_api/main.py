import asyncio
import importlib
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress

import structlog
from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from paprish_api import db, ops
from paprish_api.annotations.router import router as annotations
from paprish_api.cards.router import router as cards
from paprish_api.chat.library_router import router as library_chat
from paprish_api.chat.router import router as chat
from paprish_api.chat.turns import ChatTurns
from paprish_api.config import get_settings
from paprish_api.folders.router import router as folders
from paprish_api.local import TokenCheck, exit_with_parent, shutdown
from paprish_api.maps.router import router as maps
from paprish_api.notes.router import router as notes
from paprish_api.papers.duplicates_router import router as duplicates
from paprish_api.papers.library import Library
from paprish_api.papers.router import router as papers
from paprish_api.papers.sample import seed_sample
from paprish_api.papers.trash_router import router as trash
from paprish_api.reading.router import router as reading
from paprish_api.runs import StoppedError
from paprish_api.settings.agents import router as agents
from paprish_api.settings.providers import router as providers
from paprish_api.settings.router import router as settings_router
from paprish_api.speech.router import router as speech
from paprish_api.stores import Stores
from paprish_api.zotero.router import router as zotero
from paprish_pipeline import JobRunner
from paprish_speech import Speech

log = structlog.get_logger()

RETRY_SECONDS = 3.0
LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"]


async def _load_model_sdks() -> None:
    """Imports the model SDKs once start-up is done, so the first chat or map does not wait for them."""
    await asyncio.sleep(3)
    with suppress(Exception):
        await asyncio.to_thread(importlib.import_module, "paprish_llm.providers.anthropic")
        await asyncio.to_thread(importlib.import_module, "paprish_llm.providers.openai_compat")


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    app.state.jobs = JobRunner()
    app.state.library = None
    app.state.turns = None
    app.state.speech = Speech(settings.data_dir / "models" / "speech")
    quiet = asyncio.create_task(app.state.speech.let_go_when_idle())
    warm = asyncio.create_task(_load_model_sdks())
    orphan = asyncio.create_task(exit_with_parent())
    opened: list[db.Database] = []

    async def open_library() -> None:
        database = await db.connect(settings.database_url)
        opened.append(database)
        library = Library(Stores.open(database, settings.data_dir), app.state.jobs, settings.data_dir)
        await library.restore_settings()
        await library.resume_interrupted()
        library.vectors.embed_missing()
        turns = ChatTurns(library.stores, lambda: library.selector, library.decks.write_asked)
        await turns.recover()
        library.stop_answers = turns.stop_paper
        app.state.turns = turns
        app.state.library = library
        try:
            await seed_sample(library, settings.data_dir)
        except Exception:
            log.exception("the sample paper could not be added")

    async def keep_trying() -> None:
        while app.state.library is None:
            await asyncio.sleep(RETRY_SECONDS)
            with suppress(OSError, SQLAlchemyError):
                await open_library()

    waiting: asyncio.Task[None] | None = None
    try:
        await open_library()
    except (OSError, SQLAlchemyError) as exc:
        log.warning("database unavailable, retrying in the background", error=str(exc))
        waiting = asyncio.create_task(keep_trying())
    yield
    quiet.cancel()
    warm.cancel()
    orphan.cancel()
    await app.state.speech.close()
    if waiting:
        waiting.cancel()
        await asyncio.gather(waiting, return_exceptions=True)
    if app.state.turns:
        await app.state.turns.shutdown()
    if app.state.library:
        await app.state.library.shutdown()
    await app.state.jobs.shutdown()
    for database in opened:
        await database.close()


async def stopped(request: Request, exc: Exception) -> JSONResponse:
    return JSONResponse({"detail": "This was stopped before it finished"}, status.HTTP_409_CONFLICT)


def create_app() -> FastAPI:
    app = FastAPI(title="Paprish API", version="0.1.0", lifespan=lifespan)
    app.add_exception_handler(StoppedError, stopped)
    if token := get_settings().token:
        app.add_middleware(TokenCheck, token=token)
        app.add_api_route("/shutdown", shutdown, methods=["POST"], status_code=202, include_in_schema=False)
    # A website can point its own name at this machine to pass as same-origin; only its Host header gives it away.
    app.add_middleware(
        TrustedHostMiddleware, allowed_hosts=[*LOCAL_HOSTS, *get_settings().allowed_hosts], www_redirect=False
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=get_settings().cors_origins,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    for router in (
        ops.router,
        papers,
        trash,
        duplicates,
        maps,
        annotations,
        notes,
        reading,
        cards,
        folders,
        chat,
        library_chat,
        zotero,
        settings_router,
        providers,
        agents,
        speech,
    ):
        app.include_router(router)
    return app


app = create_app()

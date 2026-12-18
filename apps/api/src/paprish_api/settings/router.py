"""The app's status, and the choices made in Settings: models, building maps on add, and what reads PDFs."""

from fastapi import APIRouter, HTTPException, Request, status

from papergraph import AppStatus, AutoMapUpdate, ChatModelUpdate, ModelUpdate, ReaderUpdate
from paprish_api.config import get_settings
from paprish_api.deps import Lib
from paprish_api.settings.status import app_status

router = APIRouter(tags=["settings"])


@router.get("/status")
async def get_status(request: Request) -> AppStatus:
    """Answers before the database is up, so it reads the library without requiring it."""
    return await app_status(request.app.state.library, get_settings().grobid_url)


@router.put("/settings/model")
async def put_model(library: Lib, body: ModelUpdate) -> AppStatus:
    try:
        await library.use_model(body.model)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    return await app_status(library, get_settings().grobid_url)


@router.put("/settings/auto-map")
async def put_auto_map(library: Lib, body: AutoMapUpdate) -> AppStatus:
    await library.set_auto_map(body.auto_map)
    return await app_status(library, get_settings().grobid_url)


@router.put("/settings/reader")
async def put_reader(library: Lib, body: ReaderUpdate) -> AppStatus:
    """Applies to papers added from now on; those already read keep their text, which maps and notes point into."""
    await library.set_reader(body.reader)
    return await app_status(library, get_settings().grobid_url)


@router.put("/settings/chat-model")
async def put_chat_model(library: Lib, body: ChatModelUpdate) -> AppStatus:
    try:
        await library.use_chat_model(body.model or None)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    return await app_status(library, get_settings().grobid_url)

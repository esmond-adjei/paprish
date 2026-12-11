"""Which services answer, and the model that builds maps."""

import asyncio
import os

import httpx2
from fastapi import APIRouter, HTTPException, Request, status

from papergraph import AppStatus, AutoMapUpdate, ModelChoice, ModelUpdate
from paprish_api.library import Library
from paprish_api.settings import get_settings
from paprish_llm import ModelSelector, ProviderConfig, Stage

router = APIRouter(tags=["settings"])

CLAUDE = "claude-opus-5-5"


async def _answers(client: httpx2.AsyncClient, url: str) -> bool:
    try:
        return (await client.get(url)).is_success
    except httpx2.HTTPError:
        return False


async def _choices(client: httpx2.AsyncClient, name: str, config: ProviderConfig) -> list[ModelChoice]:
    """Servers without a key are asked what they host; a paid provider is listed only when its key is set."""
    if config.kind == "anthropic":
        if not (config.api_key_env and os.environ.get(config.api_key_env)):
            return []
        return [ModelChoice(ref=f"{name}:{CLAUDE}", name=CLAUDE, provider=name, local=False)]
    if config.api_key_env or not config.base_url:
        return []
    try:
        r = await client.get(f"{config.base_url.rstrip('/')}/models")
        r.raise_for_status()
        ids = [str(m["id"]) for m in r.json()["data"]]
    except httpx2.HTTPError, ValueError, KeyError, TypeError:
        return []
    return [ModelChoice(ref=f"{name}:{i}", name=i, provider=name, local=True) for i in ids if "embed" not in i]


async def app_status(library: Library | None, grobid_url: str) -> AppStatus:
    selector = library.selector if library else ModelSelector()
    async with httpx2.AsyncClient(timeout=4) as client:
        parser, lists = await asyncio.gather(
            _answers(client, f"{grobid_url.rstrip('/')}/api/isalive"),
            asyncio.gather(*(_choices(client, name, cfg) for name, cfg in sorted(selector.settings.providers.items()))),
        )
    choices = [c for found in lists for c in found]
    model = str(selector.spec(Stage.SECTION).ref)
    return AppStatus(
        database=library is not None,
        parser=parser,
        model=model,
        model_ready=any(c.ref == model for c in choices),
        choices=choices,
        auto_map=library.auto_map if library else False,
    )


@router.get("/status")
async def get_status(request: Request) -> AppStatus:
    return await app_status(request.app.state.library, get_settings().grobid_url)


@router.put("/settings/model")
async def put_model(request: Request, body: ModelUpdate) -> AppStatus:
    library: Library | None = request.app.state.library
    if library is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The library database is not available")
    try:
        await library.use_model(body.model)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    return await app_status(library, get_settings().grobid_url)


@router.put("/settings/auto-map")
async def put_auto_map(request: Request, body: AutoMapUpdate) -> AppStatus:
    library: Library | None = request.app.state.library
    if library is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The library database is not available")
    await library.set_auto_map(body.auto_map)
    return await app_status(library, get_settings().grobid_url)

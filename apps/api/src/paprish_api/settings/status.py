"""Which services answer, and which models can build maps."""

import asyncio
import os

import httpx2

from papergraph import AppStatus, ModelChoice
from paprish_api.papers.library import Library
from paprish_api.settings.connections import Connection
from paprish_llm import ModelSelector, ProviderConfig, Stage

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


def _connected(conn: Connection) -> list[ModelChoice]:
    return [
        ModelChoice(
            ref=f"{conn.id}:{m.id}",
            name=m.name,
            provider=conn.label,
            local=conn.preset == "custom" and not conn.api_key,
            context_window=m.context_window,
        )
        for m in conn.models
    ]


async def app_status(library: Library | None, grobid_url: str) -> AppStatus:
    selector = library.selector if library else ModelSelector()
    connections = library.stores.connections.all() if library else []
    connected = {c.id for c in connections}
    asked = sorted((n, cfg) for n, cfg in selector.settings.providers.items() if n not in connected)
    async with httpx2.AsyncClient(timeout=4) as client:
        parser, lists = await asyncio.gather(
            _answers(client, f"{grobid_url.rstrip('/')}/api/isalive"),
            asyncio.gather(*(_choices(client, name, cfg) for name, cfg in asked)),
        )
    agents = library.stores.connections.agents() if library else []
    choices = [c for found in lists for c in found] + [c for conn in connections for c in _connected(conn)]
    choices += [
        ModelChoice(ref=f"{a.id}:agent", name=a.label, provider="Agent", local=True, agent=True) for a in agents
    ]
    model = str(selector.spec(Stage.SECTION).ref)
    return AppStatus(
        database=library is not None,
        parser=parser,
        model=model,
        # An agent lists only itself here, so any model of a connected agent counts.
        model_ready=any(c.ref == model for c in choices) or model.partition(":")[0] in {a.id for a in agents},
        choices=choices,
        auto_map=library.auto_map if library else False,
        reader=library.reader if library else "local",
        reader_ready=library.reader_ready if library else False,
        chat_model=await library.chat_model() if library else None,
    )

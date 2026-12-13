"""Connecting providers from Settings: ask one for its models, then keep the ones chosen."""

from fastapi import APIRouter, HTTPException, Response, status

from papergraph import ConnectionIn, ProviderModel, ProviderModels, ProviderPreset, ProviderProbe, ProvidersOut
from paprish_api.deps import Lib
from paprish_api.papers.library import Library
from paprish_api.settings.connections import Connection
from paprish_llm import PRESETS, LLMError, Preset, list_models

router = APIRouter(prefix="/settings/providers", tags=["settings"])


def _preset(pid: str) -> Preset:
    if pid not in PRESETS:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"Unknown provider {pid!r}")
    return PRESETS[pid]


def _address(preset: Preset, base_url: str | None) -> str | None:
    url = (base_url or "").strip().rstrip("/") or preset.base_url
    if preset.id == "custom" and not url:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Give the server's address")
    if url and not url.startswith(("http://", "https://")):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "The address starts with http:// or https://")
    return url


def _out(library: Library) -> ProvidersOut:
    return ProvidersOut(
        presets=[
            ProviderPreset(id=p.id, label=p.label, base_url=p.base_url, needs_key=p.needs_key, keys_url=p.keys_url)
            for p in PRESETS.values()
        ],
        connections=[c.public() for c in library.stores.connections.all()],
    )


@router.get("")
async def get_providers(library: Lib) -> ProvidersOut:
    return _out(library)


@router.post("/models")
async def find_models(library: Lib, body: ProviderProbe) -> ProviderModels:
    """Free to call: listing models costs nothing at any provider."""
    preset = _preset(body.preset)
    stored = library.stores.connections.get(body.connection) if body.connection else None
    key = (body.api_key or "").strip() or (stored.api_key if stored else None)
    url = _address(preset, body.base_url or (stored.base_url if stored else None))
    try:
        found = await list_models(preset, preset.config(base_url=url, api_key=key))
    except LLMError as e:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(e)) from e
    return ProviderModels(
        models=[
            ProviderModel(id=m.id, name=m.name, context_window=m.context_window, max_output=m.max_output) for m in found
        ]
    )


async def _save(library: Library, cid: str | None, body: ConnectionIn) -> ProvidersOut:
    preset = _preset(body.preset)
    store = library.stores.connections
    was = store.get(cid) if cid else None
    if cid and not was:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such provider")
    key = (body.api_key or "").strip() or (was.api_key if was else None)
    if preset.needs_key and not key:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Add an API key")
    label = (body.label or "").strip() or (was.label if was else preset.label)
    conn = Connection(
        id=was.id if was else store.new_id(preset.id, label),
        preset=preset.id,
        label=label,
        base_url=_address(preset, body.base_url),
        api_key=key,
        models=body.models,
    )
    store.put(conn)
    await library.reload_providers()
    return _out(library)


@router.post("")
async def connect(library: Lib, body: ConnectionIn) -> ProvidersOut:
    return await _save(library, None, body)


@router.put("/{cid}")
async def update(library: Lib, cid: str, body: ConnectionIn) -> ProvidersOut:
    return await _save(library, cid, body)


@router.delete("/{cid}", status_code=status.HTTP_204_NO_CONTENT)
async def disconnect(library: Lib, cid: str) -> Response:
    library.stores.connections.delete(cid)
    await library.reload_providers()
    return Response(status_code=status.HTTP_204_NO_CONTENT)

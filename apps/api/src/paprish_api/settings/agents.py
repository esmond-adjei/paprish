"""Connecting agent harnesses that speak the Agent Client Protocol, so they can build maps and answer questions."""

import asyncio
import shlex
import time
from pathlib import Path

from fastapi import APIRouter, HTTPException, Response, status
from pydantic import BaseModel, TypeAdapter

from papergraph import AgentCheck, AgentFound, AgentIn, AgentModelOption, AgentModels, AgentPreset, AgentsOut
from paprish_api.deps import Lib
from paprish_api.papers.library import Library
from paprish_api.settings.connections import Agent
from paprish_llm import AGENTS, LLMError, agent_models, check_agent

router = APIRouter(prefix="/settings/agents", tags=["settings"])

# Starting an agent takes seconds, so its listing is kept and shown at once, and asked again after this long.
MODELS_SECONDS = 1800
_asking: dict[str, asyncio.Task[AgentModels]] = {}


class _Kept(BaseModel):
    command: list[str]
    at: float
    models: AgentModels


_KEPT = TypeAdapter(dict[str, _Kept])


def _file(library: Library) -> Path:
    return library.stores.connections.path.parent / "agent-models.json"


def _kept(library: Library) -> dict[str, _Kept]:
    try:
        return _KEPT.validate_json(_file(library).read_bytes())
    except OSError, ValueError:
        return {}


def _keep(library: Library, kept: dict[str, _Kept]) -> None:
    _file(library).write_bytes(_KEPT.dump_json(kept, indent=2))


def _argv(command: str) -> list[str]:
    try:
        argv = shlex.split(command)
    except ValueError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"That command can't be read: {e}") from e
    if not argv:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Give the command that starts the agent")
    return argv


def _out(library: Library) -> AgentsOut:
    return AgentsOut(
        presets=[AgentPreset(id=a.id, label=a.label, command=a.command, install=a.install) for a in AGENTS.values()],
        agents=[a.public() for a in library.stores.connections.agents()],
    )


@router.get("")
async def get_agents(library: Lib) -> AgentsOut:
    return _out(library)


@router.post("/check")
async def check(body: AgentCheck) -> AgentFound:
    """Starts the agent and shakes hands; no session opens, so no model runs."""
    argv = _argv(body.command)
    try:
        info = await check_agent(argv, argv[0])
    except LLMError as e:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(e)) from e
    return AgentFound(name=info.name, version=info.version)


@router.get("/{aid}/models")
async def models(library: Lib, aid: str, fresh: bool = False) -> AgentModels:
    """The kept listing at once, marked stale when old; with fresh, the agent is asked, which runs no model."""
    agent = library.stores.connections.agent(aid)
    if not agent:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such agent")
    was = _kept(library).get(aid)
    if was and was.command != agent.command:
        was = None
    if was and not fresh:
        return was.models.model_copy(update={"stale": time.time() - was.at > MODELS_SECONDS})
    # Two pickers asking at once share one start of the agent.
    if aid not in _asking:
        _asking[aid] = asyncio.create_task(_ask(library, aid, agent.command, agent.label, was))
        _asking[aid].add_done_callback(lambda _: _asking.pop(aid, None))
    try:
        return await asyncio.shield(_asking[aid])
    except LLMError as e:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(e)) from e


async def _ask(library: Library, aid: str, command: list[str], label: str, was: _Kept | None) -> AgentModels:
    found = await agent_models(command, label)
    options = [AgentModelOption(value=m.value, name=m.name) for m in found.options]
    listed = [o.value for o in options]
    # The first listing is the baseline; after it, a model not listed before stays new until looked at.
    before = {o.value for o in was.models.options} if was else set(listed)
    marked = set(was.models.new) if was else set()
    new = [v for v in listed if v in marked or v not in before]
    out = AgentModels(agent=aid, current=found.current, options=options, new=new)
    kept = _kept(library)
    kept[aid] = _Kept(command=command, at=time.time(), models=out)
    _keep(library, kept)
    return out


@router.post("/{aid}/models/seen", status_code=status.HTTP_204_NO_CONTENT)
async def seen(library: Lib, aid: str) -> Response:
    """The reader has seen the agent's new models, so they stop being marked."""
    kept = _kept(library)
    if was := kept.get(aid):
        was.models.new = []
        _keep(library, kept)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


async def _save(library: Library, aid: str | None, body: AgentIn) -> AgentsOut:
    if body.preset not in AGENTS:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"Unknown agent {body.preset!r}")
    store = library.stores.connections
    was = store.agent(aid) if aid else None
    if aid and not was:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such agent")
    label = (body.label or "").strip() or (was.label if was else AGENTS[body.preset].label)
    agent = Agent(
        id=was.id if was else store.new_id(body.preset, label),
        preset=body.preset,
        label=label,
        command=_argv(body.command),
    )
    store.put_agent(agent)
    await library.reload_providers()
    return _out(library)


@router.post("")
async def connect(library: Lib, body: AgentIn) -> AgentsOut:
    return await _save(library, None, body)


@router.put("/{aid}")
async def update(library: Lib, aid: str, body: AgentIn) -> AgentsOut:
    return await _save(library, aid, body)


@router.delete("/{aid}", status_code=status.HTTP_204_NO_CONTENT)
async def disconnect(library: Lib, aid: str) -> Response:
    library.stores.connections.delete_agent(aid)
    kept = _kept(library)
    if kept.pop(aid, None):
        _keep(library, kept)
    await library.reload_providers()
    return Response(status_code=status.HTTP_204_NO_CONTENT)

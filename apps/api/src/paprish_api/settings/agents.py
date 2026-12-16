"""Connecting agent harnesses that speak the Agent Client Protocol, so they can build maps and answer questions."""

import shlex
import time

from fastapi import APIRouter, HTTPException, Response, status

from papergraph import AgentCheck, AgentFound, AgentIn, AgentModelOption, AgentModels, AgentPreset, AgentsOut
from paprish_api.deps import Lib
from paprish_api.papers.library import Library
from paprish_api.settings.connections import Agent
from paprish_llm import AGENTS, LLMError, agent_models, check_agent

router = APIRouter(prefix="/settings/agents", tags=["settings"])

# Starting an agent takes seconds, and its list changes only when its own config does.
MODELS_SECONDS = 600
_models: dict[tuple[str, ...], tuple[float, AgentModels]] = {}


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
    """Opens a session to read the agent's models and closes it unused, so no model runs."""
    agent = library.stores.connections.agent(aid)
    if not agent:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such agent")
    key = tuple(agent.command)
    if not fresh and (hit := _models.get(key)) and time.monotonic() - hit[0] < MODELS_SECONDS:
        return hit[1]
    try:
        found = await agent_models(agent.command, agent.label)
    except LLMError as e:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(e)) from e
    out = AgentModels(
        agent=aid,
        current=found.current,
        options=[AgentModelOption(value=m.value, name=m.name) for m in found.options],
    )
    _models[key] = (time.monotonic(), out)
    return out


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
    await library.reload_providers()
    return Response(status_code=status.HTTP_204_NO_CONTENT)

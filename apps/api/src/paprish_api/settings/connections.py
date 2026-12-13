"""Providers and agents connected in Settings, in one file only the user's account can read, since it holds keys."""

import os
import re
import shlex
from pathlib import Path

from pydantic import BaseModel, Field

from papergraph import AgentConnection, ProviderConnection, ProviderModel
from paprish_llm import PRESETS, LLMSettings, ProviderConfig, Stage, StageConfig

# A server on the user's own machine or network may read a whole paper slowly.
SERVER_TIMEOUT = 1800
RESERVED = {"local"}


class Connection(BaseModel):
    id: str
    preset: str
    label: str
    base_url: str | None = None
    api_key: str | None = None
    models: list[ProviderModel] = Field(default_factory=list)

    def config(self) -> ProviderConfig:
        timeout = SERVER_TIMEOUT if self.preset == "custom" else None
        return PRESETS[self.preset].config(base_url=self.base_url, api_key=self.api_key, timeout=timeout)

    def public(self) -> ProviderConnection:
        return ProviderConnection(
            id=self.id,
            preset=self.preset,
            label=self.label,
            base_url=self.base_url,
            key_hint=self.api_key[-4:] if self.api_key else None,
            models=self.models,
        )


class Agent(BaseModel):
    id: str
    preset: str
    label: str
    command: list[str]

    def config(self) -> ProviderConfig:
        return ProviderConfig(kind="acp", command=self.command, label=self.label)

    def public(self) -> AgentConnection:
        return AgentConnection(id=self.id, preset=self.preset, label=self.label, command=shlex.join(self.command))


class Saved(BaseModel):
    connections: list[Connection] = Field(default_factory=list)
    agents: list[Agent] = Field(default_factory=list)


class ConnectionStore:
    def __init__(self, path: Path) -> None:
        self.path = path

    def _read(self) -> Saved:
        return Saved.model_validate_json(self.path.read_text()) if self.path.exists() else Saved()

    def all(self) -> list[Connection]:
        return self._read().connections

    def agents(self) -> list[Agent]:
        return self._read().agents

    def agent(self, aid: str) -> Agent | None:
        return next((a for a in self.agents() if a.id == aid), None)

    def put_agent(self, agent: Agent) -> None:
        saved = self._read()
        self._write(saved.connections, [*(a for a in saved.agents if a.id != agent.id), agent])

    def delete_agent(self, aid: str) -> None:
        saved = self._read()
        self._write(saved.connections, [a for a in saved.agents if a.id != aid])

    def get(self, cid: str) -> Connection | None:
        return next((c for c in self.all() if c.id == cid), None)

    def put(self, conn: Connection) -> None:
        saved = self._read()
        self._write([*(c for c in saved.connections if c.id != conn.id), conn], saved.agents)

    def delete(self, cid: str) -> None:
        saved = self._read()
        self._write([c for c in saved.connections if c.id != cid], saved.agents)

    def new_id(self, preset: str, label: str) -> str:
        base = preset if preset != "custom" else re.sub(r"[^a-z0-9]+", "-", label.lower()).strip("-") or "server"
        saved = self._read()
        taken = {c.id for c in saved.connections} | {a.id for a in saved.agents} | RESERVED
        cid, n = base, 2
        while cid in taken:
            cid, n = f"{base}-{n}", n + 1
        return cid

    def settings(self, model: str | None, chat_model: str | None = None) -> LLMSettings:
        """Model settings with every connection and agent added; a connection wins over a preset of its name."""
        saved = self._read()
        providers = {c.id: c.config() for c in saved.connections} | {a.id: a.config() for a in saved.agents}
        stages = {Stage.CHAT: StageConfig(model=chat_model)} if chat_model else {}
        if model:
            return LLMSettings(providers=providers, stages=stages, default_model=model)
        return LLMSettings(providers=providers, stages=stages)

    def _write(self, conns: list[Connection], agents: list[Agent]) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(Saved(connections=conns, agents=agents).model_dump_json(indent=2))
        os.replace(tmp, self.path)

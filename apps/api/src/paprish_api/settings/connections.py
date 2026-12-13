"""Providers connected in Settings, kept in one file only the user's account can read, since it holds their keys."""

import os
import re
from pathlib import Path

from pydantic import BaseModel, Field

from papergraph import ProviderConnection, ProviderModel
from paprish_llm import PRESETS, LLMSettings, ProviderConfig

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


class Saved(BaseModel):
    connections: list[Connection] = Field(default_factory=list)


class ConnectionStore:
    def __init__(self, path: Path) -> None:
        self.path = path

    def all(self) -> list[Connection]:
        if not self.path.exists():
            return []
        return Saved.model_validate_json(self.path.read_text()).connections

    def get(self, cid: str) -> Connection | None:
        return next((c for c in self.all() if c.id == cid), None)

    def put(self, conn: Connection) -> None:
        rest = [c for c in self.all() if c.id != conn.id]
        self._write([*rest, conn])

    def delete(self, cid: str) -> None:
        self._write([c for c in self.all() if c.id != cid])

    def new_id(self, preset: str, label: str) -> str:
        base = preset if preset != "custom" else re.sub(r"[^a-z0-9]+", "-", label.lower()).strip("-") or "server"
        taken = {c.id for c in self.all()} | RESERVED
        cid, n = base, 2
        while cid in taken:
            cid, n = f"{base}-{n}", n + 1
        return cid

    def settings(self, model: str | None) -> LLMSettings:
        """The app's model settings with every connected provider added; a connection wins over a preset of its name."""
        providers = {c.id: c.config() for c in self.all()}
        return LLMSettings(providers=providers, default_model=model) if model else LLMSettings(providers=providers)

    def _write(self, conns: list[Connection]) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(Saved(connections=conns).model_dump_json(indent=2))
        os.replace(tmp, self.path)

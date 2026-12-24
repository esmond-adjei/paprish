"""Providers a person can connect from Settings, and how to ask each one which models it offers."""

import asyncio
import re
from dataclasses import dataclass
from typing import Any, Literal

import httpx2

from paprish_llm.config import LimitField, ProviderConfig, ProviderKind
from paprish_llm.types import LLMError

Lister = Literal["anthropic", "gemini", "openai"]

ANTHROPIC_URL = "https://api.anthropic.com"
GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta"
# Listed by OpenAI-style servers but unable to chat.
NOT_CHAT = re.compile(r"embed|whisper|tts|dall-e|moderation|transcri|realtime|rerank|-image|audio|guard", re.I)
CONTEXT_KEYS = ("context_window", "context_length", "max_context_length", "max_input_tokens", "inputTokenLimit")


@dataclass(frozen=True)
class Preset:
    id: str
    label: str
    kind: ProviderKind
    base_url: str | None
    lister: Lister = "openai"
    needs_key: bool = True
    keys_url: str | None = None
    reasoning_effort: bool = False
    limit_field: LimitField = "max_completion_tokens"

    def config(
        self, base_url: str | None = None, api_key: str | None = None, timeout: float | None = None
    ) -> ProviderConfig:
        return ProviderConfig(
            kind=self.kind,
            base_url=base_url or self.base_url,
            api_key=api_key or None,
            reasoning_effort=self.reasoning_effort,
            limit_field=self.limit_field,
            timeout=timeout,
        )


PRESETS: dict[str, Preset] = {
    p.id: p
    for p in (
        Preset(
            "anthropic",
            "Anthropic",
            "anthropic",
            None,
            "anthropic",
            keys_url="https://console.anthropic.com/settings/keys",
        ),
        Preset(
            "openai",
            "OpenAI",
            "openai_compatible",
            "https://api.openai.com/v1",
            keys_url="https://platform.openai.com/api-keys",
            reasoning_effort=True,
        ),
        Preset(
            "openrouter",
            "OpenRouter",
            "openai_compatible",
            "https://openrouter.ai/api/v1",
            keys_url="https://openrouter.ai/keys",
        ),
        Preset(
            "google",
            "Google Gemini",
            "openai_compatible",
            f"{GEMINI_URL}/openai",
            "gemini",
            keys_url="https://aistudio.google.com/apikey",
            reasoning_effort=True,
        ),
        Preset(
            "groq",
            "Groq",
            "openai_compatible",
            "https://api.groq.com/openai/v1",
            keys_url="https://console.groq.com/keys",
        ),
        Preset(
            "mistral",
            "Mistral",
            "openai_compatible",
            "https://api.mistral.ai/v1",
            keys_url="https://console.mistral.ai/api-keys",
            limit_field="max_tokens",
        ),
        Preset(
            "deepseek",
            "DeepSeek",
            "openai_compatible",
            "https://api.deepseek.com/v1",
            keys_url="https://platform.deepseek.com/api_keys",
        ),
        Preset(
            "together",
            "Together AI",
            "openai_compatible",
            "https://api.together.xyz/v1",
            keys_url="https://api.together.ai/settings/api-keys",
        ),
        Preset("xai", "xAI", "openai_compatible", "https://api.x.ai/v1", keys_url="https://console.x.ai"),
        Preset("custom", "Other OpenAI-compatible server", "openai_compatible", None, needs_key=False),
    )
}


@dataclass(frozen=True)
class ModelInfo:
    id: str
    name: str
    context_window: int | None = None
    max_output: int | None = None


def _int(value: Any) -> int | None:
    return value if isinstance(value, int) and value > 0 else None


def _context(m: dict[str, Any]) -> int | None:
    for key in CONTEXT_KEYS:
        if found := _int(m.get(key)):
            return found
    top = m.get("top_provider")
    return _int(top.get("context_length")) if isinstance(top, dict) else None


async def _get(
    client: httpx2.AsyncClient, url: str, headers: dict[str, str], params: dict[str, Any] | None = None
) -> Any:
    try:
        r = await client.get(url, headers=headers, params=params)
    except httpx2.HTTPError as e:
        raise LLMError(f"Could not reach {url}") from e
    if r.status_code in (401, 403):
        raise LLMError("The provider rejected your key. Check that it's correct and still active.")
    if not r.is_success:
        raise LLMError(f"The provider answered {r.status_code} when asked for its models")
    try:
        return r.json()
    except ValueError as e:
        raise LLMError("The provider's model list was not JSON") from e


async def _anthropic(client: httpx2.AsyncClient, config: ProviderConfig) -> list[ModelInfo]:
    headers = {"x-api-key": config.key() or "", "anthropic-version": "2023-06-01"}
    url = f"{(config.base_url or ANTHROPIC_URL).rstrip('/')}/v1/models"
    out: list[ModelInfo] = []
    params: dict[str, Any] = {"limit": 1000}
    while True:
        page = await _get(client, url, headers, params)
        for m in page.get("data", []):
            out.append(
                ModelInfo(
                    m["id"],
                    m.get("display_name") or m["id"],
                    _int(m.get("max_input_tokens")),
                    _int(m.get("max_tokens")),
                )
            )
        if not page.get("has_more") or not page.get("last_id"):
            return out
        params = {"limit": 1000, "after_id": page["last_id"]}


async def _gemini(client: httpx2.AsyncClient, config: ProviderConfig) -> list[ModelInfo]:
    # The OpenAI-style list has no context windows; the native one does.
    headers = {"x-goog-api-key": config.key() or ""}
    out: list[ModelInfo] = []
    params: dict[str, Any] = {"pageSize": 1000}
    while True:
        page = await _get(client, f"{GEMINI_URL}/models", headers, params)
        for m in page.get("models", []):
            if "generateContent" not in m.get("supportedGenerationMethods", []):
                continue
            mid = str(m["name"]).removeprefix("models/")
            out.append(
                ModelInfo(
                    mid, m.get("displayName") or mid, _int(m.get("inputTokenLimit")), _int(m.get("outputTokenLimit"))
                )
            )
        if not page.get("nextPageToken"):
            return out
        params = {"pageSize": 1000, "pageToken": page["nextPageToken"]}


async def _ollama_context(client: httpx2.AsyncClient, root: str, model: str) -> int | None:
    try:
        r = await client.post(f"{root}/api/show", json={"model": model})
        info = r.json().get("model_info", {}) if r.is_success else {}
    except httpx2.HTTPError, ValueError:
        return None
    return next((_int(v) for k, v in info.items() if k.endswith(".context_length")), None)


async def _openai(client: httpx2.AsyncClient, config: ProviderConfig) -> list[ModelInfo]:
    if not config.base_url:
        raise LLMError("Add the server's address")
    key = config.key()
    base = config.base_url.rstrip("/")
    body = await _get(client, f"{base}/models", {"Authorization": f"Bearer {key}"} if key else {})
    rows = body if isinstance(body, list) else body.get("data", []) if isinstance(body, dict) else []
    out = [
        ModelInfo(str(m["id"]), m.get("display_name") or m.get("name") or str(m["id"]), _context(m), None)
        for m in rows
        if isinstance(m, dict) and m.get("id") and not NOT_CHAT.search(str(m["id"]))
    ]
    # Ollama keeps context windows behind its own API, beside the OpenAI-style one.
    if base.endswith("/v1") and out and all(m.context_window is None for m in out):
        root = base.removesuffix("/v1")
        found = await asyncio.gather(*(_ollama_context(client, root, m.id) for m in out[:60]))
        out = [ModelInfo(m.id, m.name, c, m.max_output) for m, c in zip(out, found, strict=False)] + out[60:]
    return out


async def list_models(
    preset: Preset, config: ProviderConfig, client: httpx2.AsyncClient | None = None
) -> list[ModelInfo]:
    """Raises LLMError with a message fit to show."""
    if preset.needs_key and not config.key():
        raise LLMError("Add an API key first")
    lister = {"anthropic": _anthropic, "gemini": _gemini, "openai": _openai}[preset.lister]
    if client is not None:
        found = await lister(client, config)
    else:
        async with httpx2.AsyncClient(timeout=15) as own:
            found = await lister(own, config)
    return sorted({m.id: m for m in found}.values(), key=lambda m: m.name.lower())


@dataclass(frozen=True)
class AgentPreset:
    """An agent harness that speaks the Agent Client Protocol, and how to run it."""

    id: str
    label: str
    command: str
    install: str | None = None


AGENTS: dict[str, AgentPreset] = {
    a.id: a
    for a in (
        AgentPreset(
            "claude-code", "Claude Code", "claude-agent-acp", "npm install -g @agentclientprotocol/claude-agent-acp"
        ),
        AgentPreset("codex", "Codex", "codex-acp", "npm install -g @agentclientprotocol/codex-acp"),
        AgentPreset("opencode", "OpenCode", "opencode acp"),
        AgentPreset("gemini", "Gemini CLI", "gemini --acp"),
        AgentPreset("copilot", "GitHub Copilot CLI", "copilot --acp --stdio"),
        AgentPreset("custom", "Another ACP agent", ""),
    )
}

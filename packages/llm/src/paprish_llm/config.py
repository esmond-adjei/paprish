import os
from typing import Any, Literal

from pydantic import BaseModel, Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from paprish_llm.types import Effort, ModelRef, Stage

ProviderKind = Literal["anthropic", "openai_compatible", "acp"]
LimitField = Literal["max_completion_tokens", "max_tokens"]


class ProviderConfig(BaseModel):
    kind: ProviderKind
    base_url: str | None = None
    api_key_env: str | None = Field(default=None, description="Name of the env var holding the key, never the key")
    api_key: SecretStr | None = Field(default=None, description="A key entered in Settings; wins over api_key_env")
    reasoning_effort: bool = Field(default=False, description="Send effort as OpenAI reasoning_effort")
    limit_field: LimitField = Field(
        default="max_completion_tokens", description="The request field for the longest answer allowed"
    )
    command: list[str] | None = Field(default=None, description="An ACP agent's program and arguments")
    label: str | None = Field(default=None, description="The name people know the provider by")
    timeout: float | None = Field(
        default=None, description="Seconds to wait for one request; the SDK's default if unset"
    )

    def key(self) -> str | None:
        if self.api_key:
            return self.api_key.get_secret_value()
        return os.environ.get(self.api_key_env) if self.api_key_env else None


class StageConfig(BaseModel):
    model: str | None = Field(default=None, description="provider:model; falls back to default_model")
    effort: Effort = "medium"
    max_tokens: int = 64000

    @field_validator("model")
    @classmethod
    def _valid_ref(cls, v: str | None) -> str | None:
        if v is not None:
            ModelRef.parse(v)
        return v


def _default_providers() -> dict[str, ProviderConfig]:
    return {
        # A local model reading a whole paper with thinking on can take far longer than a hosted one.
        "local": ProviderConfig(kind="openai_compatible", base_url="http://localhost:11434/v1", timeout=1800),
        "anthropic": ProviderConfig(kind="anthropic", api_key_env="ANTHROPIC_API_KEY"),
        "openai": ProviderConfig(kind="openai_compatible", api_key_env="OPENAI_API_KEY", reasoning_effort=True),
        "openrouter": ProviderConfig(
            kind="openai_compatible", base_url="https://openrouter.ai/api/v1", api_key_env="OPENROUTER_API_KEY"
        ),
    }


def _default_stages() -> dict[Stage, StageConfig]:
    return {
        Stage.TERMS: StageConfig(effort="medium"),
        Stage.SECTION: StageConfig(effort="medium"),
        Stage.SYNTHESIS: StageConfig(effort="high"),
        Stage.REFERENCES: StageConfig(effort="medium"),
        Stage.VERIFY: StageConfig(effort="medium"),
        # A reader waits on every answer, so chat thinks less and writes less.
        Stage.CHAT: StageConfig(effort="low", max_tokens=8000),
        Stage.EVAL: StageConfig(effort="medium", max_tokens=16000),
    }


class LLMSettings(BaseSettings):
    """Env example: PAPRISH_LLM_STAGES__SYNTHESIS__MODEL=anthropic:claude-opus-5-5"""

    model_config = SettingsConfigDict(
        env_prefix="PAPRISH_LLM_", env_nested_delimiter="__", env_file=".env", extra="ignore"
    )

    default_model: str = "local:qwen4:35b-a3b"
    # Finds sentences by meaning; null turns it off and questions use keywords alone.
    embedding_model: str | None = "local:qwen3-embedding:8b"
    embedding_dimensions: int = 1024
    providers: dict[str, ProviderConfig] = Field(default_factory=_default_providers)
    stages: dict[Stage, StageConfig] = Field(default_factory=_default_stages)

    @model_validator(mode="before")
    @classmethod
    def _merge_defaults(cls, data: Any) -> Any:
        # Env vars set single nested keys; without a deep merge they would wipe the other defaults.
        if not isinstance(data, dict):
            return data
        defaults = {
            "providers": {k: v.model_dump() for k, v in _default_providers().items()},
            "stages": {str(k): v.model_dump() for k, v in _default_stages().items()},
        }
        merged = dict(data)
        for key, base in defaults.items():
            given = data.get(key) or {}
            merged[key] = {
                name: {**base.get(name, {}), **_as_dict(given.get(name))} for name in base.keys() | given.keys()
            }
        return merged

    @field_validator("default_model")
    @classmethod
    def _valid_default(cls, v: str) -> str:
        ModelRef.parse(v)
        return v


def _as_dict(value: Any) -> dict[str, Any]:
    if value is None:
        return {}
    if isinstance(value, BaseModel):
        return value.model_dump(exclude_unset=True)
    return dict(value)

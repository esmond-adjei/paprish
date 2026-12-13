from dataclasses import dataclass

from paprish_llm.config import LLMSettings, ProviderConfig
from paprish_llm.providers.acp import AcpProvider
from paprish_llm.providers.anthropic import AnthropicProvider
from paprish_llm.providers.openai_compat import OpenAICompatibleProvider
from paprish_llm.types import ModelRef, Provider, Stage, StageSpec


@dataclass(frozen=True)
class ProviderInfo:
    name: str
    kind: str
    base_url: str | None
    configured: bool


def _build(name: str, config: ProviderConfig) -> Provider:
    if config.kind == "anthropic":
        return AnthropicProvider(name, config)
    if config.kind == "acp":
        return AcpProvider(name, config)
    return OpenAICompatibleProvider(name, config)


class ModelSelector:
    """Resolves which provider and model runs each pipeline stage; a per-call override wins."""

    def __init__(self, settings: LLMSettings | None = None) -> None:
        self.settings = settings or LLMSettings()
        self._providers: dict[str, Provider] = {}

    def spec(self, stage: Stage, override: str | None = None) -> StageSpec:
        cfg = self.settings.stages[stage]
        ref = ModelRef.parse(override or cfg.model or self.settings.default_model)
        if ref.provider not in self.settings.providers:
            known = ", ".join(sorted(self.settings.providers))
            raise ValueError(f"unknown provider {ref.provider!r} for stage {stage}; configured: {known}")
        return StageSpec(stage=stage, ref=ref, effort=cfg.effort, max_tokens=cfg.max_tokens)

    def provider(self, name: str) -> Provider:
        if name not in self._providers:
            self._providers[name] = _build(name, self.settings.providers[name])
        return self._providers[name]

    def for_stage(self, stage: Stage, override: str | None = None) -> tuple[Provider, StageSpec]:
        spec = self.spec(stage, override)
        return self.provider(spec.ref.provider), spec

    def describe(self) -> tuple[list[ProviderInfo], dict[Stage, StageSpec]]:
        """Safe to expose: names whether a key is present, never the key."""
        providers = [
            ProviderInfo(
                name=name,
                kind=cfg.kind,
                base_url=cfg.base_url,
                configured=cfg.api_key_env is None or bool(cfg.key()),
            )
            for name, cfg in sorted(self.settings.providers.items())
        ]
        return providers, {stage: self.spec(stage) for stage in Stage}

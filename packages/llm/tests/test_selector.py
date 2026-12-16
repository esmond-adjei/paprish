from pathlib import Path

import pytest
from pydantic import ValidationError

from paprish_llm import LLMSettings, ModelRef, ModelSelector, Stage
from paprish_llm.providers.anthropic import AnthropicProvider
from paprish_llm.providers.openai_compat import OpenAICompatibleProvider


@pytest.fixture(autouse=True)
def clean_env(monkeypatch: pytest.MonkeyPatch, tmp_path: object) -> None:
    import os

    for key in list(os.environ):
        if key.startswith("PAPRISH_LLM_"):
            monkeypatch.delenv(key)
    monkeypatch.chdir(tmp_path)  # type: ignore[arg-type]


@pytest.mark.parametrize(
    ("raw", "provider", "model"),
    [
        ("anthropic:claude-opus-5-5", "anthropic", "claude-opus-5-5"),
        ("local:qwen4:35b-a3b", "local", "qwen4:35b-a3b"),
        ("openrouter:meta/llama-5:free", "openrouter", "meta/llama-5:free"),
    ],
)
def test_model_ref_splits_on_first_colon(raw: str, provider: str, model: str) -> None:
    ref = ModelRef.parse(raw)
    assert (ref.provider, ref.model) == (provider, model)
    assert str(ref) == raw


@pytest.mark.parametrize("raw", ["claude-opus-5-5", ":model", "provider:", ""])
def test_model_ref_rejects_malformed(raw: str) -> None:
    with pytest.raises(ValueError, match="provider:model"):
        ModelRef.parse(raw)


def test_defaults_use_local_server(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    # A developer's own .env must not decide what the defaults are.
    monkeypatch.chdir(tmp_path)
    s = ModelSelector()
    provider, spec = s.for_stage(Stage.SYNTHESIS)
    assert isinstance(provider, OpenAICompatibleProvider)
    assert str(spec.ref) == "local:qwen4:35b-a3b"
    assert spec.effort == "high"
    assert s.settings.providers["local"].base_url == "http://localhost:11434/v1"


def test_env_overrides_one_stage_without_losing_other_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PAPRISH_LLM_STAGES__SYNTHESIS__MODEL", "anthropic:claude-opus-5-5")
    s = ModelSelector()
    provider, spec = s.for_stage(Stage.SYNTHESIS)
    assert isinstance(provider, AnthropicProvider)
    assert spec.effort == "high"
    assert str(s.spec(Stage.SECTION).ref) == "local:qwen4:35b-a3b"
    assert set(s.settings.providers) >= {"local", "anthropic", "openai", "openrouter"}


def test_env_adds_a_custom_provider(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PAPRISH_LLM_PROVIDERS__VLLM__KIND", "openai_compatible")
    monkeypatch.setenv("PAPRISH_LLM_PROVIDERS__VLLM__BASE_URL", "http://gpu-box:8000/v1")
    monkeypatch.setenv("PAPRISH_LLM_DEFAULT_MODEL", "vllm:qwen4-72b")
    _, spec = ModelSelector().for_stage(Stage.VERIFY)
    assert str(spec.ref) == "vllm:qwen4-72b"


def test_override_wins_over_config() -> None:
    _, spec = ModelSelector().for_stage(Stage.SECTION, override="openai:gpt-6")
    assert str(spec.ref) == "openai:gpt-6"


def test_unknown_provider_is_reported() -> None:
    with pytest.raises(ValueError, match="unknown provider 'nope'"):
        ModelSelector().spec(Stage.SECTION, override="nope:model")


def test_invalid_model_in_settings_fails_fast() -> None:
    with pytest.raises(ValidationError):
        LLMSettings(default_model="no-provider")


def test_describe_never_exposes_keys(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-secret")
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    providers, stages = ModelSelector().describe()
    by_name = {p.name: p for p in providers}
    assert by_name["anthropic"].configured is True
    assert by_name["openai"].configured is False
    assert by_name["local"].configured is True
    assert "sk-secret" not in repr(providers)
    assert set(stages) == set(Stage)


def test_providers_are_reused() -> None:
    s = ModelSelector()
    assert s.provider("local") is s.provider("local")

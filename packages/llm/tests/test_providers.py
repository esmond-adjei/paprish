from contextlib import asynccontextmanager
from types import SimpleNamespace
from typing import Any

import httpx2
import openai as openai_sdk
import pytest
from pydantic import BaseModel

from paprish_llm import (
    LLMError,
    LLMRefusalError,
    LLMTruncatedError,
    ModelRef,
    ProviderConfig,
    Stage,
    StageSpec,
    StructuredRequest,
)
from paprish_llm.config import LLMSettings
from paprish_llm.providers.anthropic import FALLBACK_BETA, AnthropicProvider
from paprish_llm.providers.openai_compat import OpenAICompatibleProvider


class Claim(BaseModel):
    label: str
    sentence_ids: list[str]


CLAIM = Claim(label="Attention suffices", sentence_ids=["s0001"])
REQUEST = StructuredRequest(instructions="Extract the claim.", output=Claim, document="[s0001] ...", system="sys")


def spec(ref: str, effort: Any = "high") -> StageSpec:
    return StageSpec(stage=Stage.SYNTHESIS, ref=ModelRef.parse(ref), effort=effort, max_tokens=1000)


class FakeAnthropic:
    def __init__(self, message: Any) -> None:
        self.calls: list[dict[str, Any]] = []
        self._message = message
        self.beta = SimpleNamespace(messages=SimpleNamespace(stream=self._stream))

    @asynccontextmanager
    async def _stream(self, **kwargs: Any) -> Any:
        self.calls.append(kwargs)

        async def get_final_message() -> Any:
            return self._message

        yield SimpleNamespace(get_final_message=get_final_message)


def anthropic_message(stop_reason: str = "end_turn", parsed: Any = CLAIM, category: str | None = None) -> Any:
    return SimpleNamespace(
        model="claude-opus-5-5",
        stop_reason=stop_reason,
        stop_details=SimpleNamespace(category=category) if category else None,
        parsed_output=parsed,
        usage=SimpleNamespace(
            input_tokens=10, output_tokens=5, cache_read_input_tokens=900, cache_creation_input_tokens=None
        ),
    )


def anthropic(message: Any) -> tuple[AnthropicProvider, FakeAnthropic]:
    fake = FakeAnthropic(message)
    return AnthropicProvider("anthropic", ProviderConfig(kind="anthropic"), client=fake), fake  # type: ignore[arg-type]


async def test_anthropic_request_shape() -> None:
    provider, fake = anthropic(anthropic_message())
    result = await provider.structured(REQUEST, spec("anthropic:claude-opus-5-5"))
    call = fake.calls[0]
    assert call["output_format"] is Claim
    assert call["thinking"] == {"type": "adaptive"}
    assert call["output_config"] == {"effort": "high"}
    assert call["betas"] == [FALLBACK_BETA]
    assert call["fallbacks"] == "default"
    doc, instructions = call["messages"][0]["content"]
    assert doc["cache_control"] == {"type": "ephemeral"}
    assert instructions["text"] == "Extract the claim."
    assert result.output == CLAIM
    assert result.served_by == "anthropic:claude-opus-5-5"
    assert result.usage.cache_read_tokens == 900


async def test_anthropic_skips_fallbacks_for_models_without_them() -> None:
    provider, fake = anthropic(anthropic_message())
    await provider.structured(REQUEST, spec("anthropic:claude-haiku-5-5"))
    assert "fallbacks" not in {k for k, v in fake.calls[0].items() if type(v).__name__ != "Omit"}


async def test_anthropic_refusal() -> None:
    provider, _ = anthropic(anthropic_message("refusal", parsed=None, category="cyber"))
    with pytest.raises(LLMRefusalError) as err:
        await provider.structured(REQUEST, spec("anthropic:claude-opus-5-5"))
    assert err.value.category == "cyber"


async def test_anthropic_truncation() -> None:
    provider, _ = anthropic(anthropic_message("max_tokens", parsed=None))
    with pytest.raises(LLMTruncatedError):
        await provider.structured(REQUEST, spec("anthropic:claude-opus-5-5"))


class FakeOpenAI:
    def __init__(self, completion: Any) -> None:
        self.calls: list[dict[str, Any]] = []
        self._completion = completion
        self.chat = SimpleNamespace(completions=SimpleNamespace(parse=self._parse))

    async def _parse(self, **kwargs: Any) -> Any:
        self.calls.append(kwargs)
        if isinstance(self._completion, Exception):
            raise self._completion
        return self._completion


def completion(finish: str = "stop", parsed: Any = CLAIM, refusal: str | None = None) -> Any:
    return SimpleNamespace(
        model="qwen4:35b-a3b",
        choices=[SimpleNamespace(finish_reason=finish, message=SimpleNamespace(parsed=parsed, refusal=refusal))],
        usage=SimpleNamespace(
            prompt_tokens=74, completion_tokens=290, prompt_tokens_details=SimpleNamespace(cached_tokens=0)
        ),
    )


def openai(c: Any, reasoning: bool = False) -> tuple[OpenAICompatibleProvider, FakeOpenAI]:
    fake = FakeOpenAI(c)
    cfg = ProviderConfig(kind="openai_compatible", base_url="http://x/v1", reasoning_effort=reasoning)
    return OpenAICompatibleProvider("local", cfg, client=fake), fake  # type: ignore[arg-type]


async def test_openai_request_shape() -> None:
    provider, fake = openai(completion())
    result = await provider.structured(REQUEST, spec("local:qwen4:35b-a3b"))
    call = fake.calls[0]
    assert call["model"] == "qwen4:35b-a3b"
    assert call["response_format"] is Claim
    assert [m["role"] for m in call["messages"]] == ["system", "user", "user"]
    assert call["messages"][1]["content"] == "[s0001] ..."
    assert "reasoning_effort" not in call
    assert result.served_by == "local:qwen4:35b-a3b"
    assert result.usage.output_tokens == 290


async def test_openai_maps_effort_when_supported() -> None:
    provider, fake = openai(completion(), reasoning=True)
    await provider.structured(REQUEST, spec("openai:gpt-6", effort="max"))
    assert fake.calls[0]["reasoning_effort"] == "high"


@pytest.mark.parametrize(
    ("c", "error"),
    [(completion(refusal="no", parsed=None), LLMRefusalError), (completion("length", parsed=None), LLMTruncatedError)],
)
async def test_openai_failures(c: Any, error: type[Exception]) -> None:
    provider, _ = openai(c)
    with pytest.raises(error):
        await provider.structured(REQUEST, spec("local:qwen4:35b-a3b"))


async def test_openai_client_errors_become_llm_errors() -> None:
    provider, _ = openai(openai_sdk.APITimeoutError(request=httpx2.Request("POST", "http://x/v1")))
    with pytest.raises(LLMError, match="local: Request timed out"):
        await provider.structured(REQUEST, spec("local:qwen4:35b-a3b"))
    provider, _ = openai(openai_sdk.LengthFinishReasonError(completion=completion("length")))
    with pytest.raises(LLMTruncatedError):
        await provider.structured(REQUEST, spec("local:qwen4:35b-a3b"))


def test_only_the_local_server_waits_longer_than_the_sdk_default() -> None:
    providers = LLMSettings().providers
    assert providers["local"].timeout == 1800
    assert providers["openai"].timeout is None


def test_a_picture_travels_with_its_question_in_each_provider_format() -> None:
    from paprish_llm import ChatRequest, ChatTurn
    from paprish_llm.providers import anthropic, openai_compat

    url = "data:image/jpeg;base64,/9j/4AAQ"
    request = ChatRequest(document="paper", turns=[ChatTurn("user", "What is this?", (url,))])
    last = openai_compat.build_chat(request)[-1]
    assert last["content"] == [
        {"type": "text", "text": "What is this?"},
        {"type": "image_url", "image_url": {"url": url}},
    ]
    blocks = anthropic.build_chat(request)[0]["content"]
    assert blocks[1] == {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": "/9j/4AAQ"}}
    assert blocks[-1] == {"type": "text", "text": "What is this?"}

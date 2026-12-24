import os
from contextlib import asynccontextmanager
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import anthropic as anthropic_sdk
import httpx2
import openai as openai_sdk
import pytest
from pydantic import BaseModel, SecretStr

from paprish_llm import (
    PRESETS,
    ChatRequest,
    ChatTurn,
    LLMError,
    LLMRefusalError,
    LLMTruncatedError,
    ModelRef,
    ProviderConfig,
    Stage,
    StageSpec,
    Step,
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


def anthropic_message(
    stop_reason: str = "end_turn", text: str = CLAIM.model_dump_json(), category: str | None = None
) -> Any:
    return SimpleNamespace(
        model="claude-opus-5-5",
        stop_reason=stop_reason,
        stop_details=SimpleNamespace(category=category) if category else None,
        content=[SimpleNamespace(type="text", text='{"label": "cut'), SimpleNamespace(type="text", text=text)],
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
    assert call["thinking"] == {"type": "adaptive"}
    assert call["output_config"]["effort"] == "high"
    assert set(call["output_config"]["format"]["schema"]["properties"]) == {"label", "sentence_ids"}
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
    await provider.structured(REQUEST, spec("anthropic:claude-sonnet-5-6"))
    assert fake.calls.pop()["fallbacks"] == "default"
    await provider.structured(REQUEST, spec("anthropic:claude-haiku-5-5"))
    assert "fallbacks" not in {k for k, v in fake.calls[0].items() if type(v).__name__ != "Omit"}


@pytest.mark.parametrize(
    ("model", "effort"), [("claude-haiku-4-5-20251001", None), ("claude-opus-4-5-20251101", "high")]
)
async def test_anthropic_models_without_adaptive_thinking_are_not_sent_it(model: str, effort: str | None) -> None:
    provider, fake = anthropic(anthropic_message())
    await provider.structured(REQUEST, spec(f"anthropic:{model}"))
    call = fake.calls[0]
    assert call["thinking"] is anthropic_sdk.omit
    assert call["output_config"].get("effort") == effort
    assert "format" in call["output_config"]


async def test_anthropic_refusal_and_truncation_are_told_apart() -> None:
    provider, _ = anthropic(anthropic_message("refusal", text="", category="cyber"))
    with pytest.raises(LLMRefusalError) as err:
        await provider.structured(REQUEST, spec("anthropic:claude-opus-5-5"))
    assert err.value.category == "cyber"
    provider, _ = anthropic(anthropic_message("max_tokens", text='{"label": "cu'))
    with pytest.raises(LLMTruncatedError):
        await provider.structured(REQUEST, spec("anthropic:claude-opus-5-5"))


def replying(reply: httpx2.Response) -> httpx2.AsyncClient:
    return httpx2.AsyncClient(transport=httpx2.MockTransport(lambda _: reply))


async def test_anthropic_failures_become_llm_errors() -> None:
    busy = httpx2.Response(529, json={"type": "error", "error": {"type": "overloaded_error", "message": "Overloaded"}})
    client = anthropic_sdk.AsyncAnthropic(api_key="k", max_retries=0, http_client=replying(busy))
    provider = AnthropicProvider("anthropic", ProviderConfig(kind="anthropic"), client=client)
    ask = spec("anthropic:claude-opus-5-5")
    with pytest.raises(LLMError, match="Overloaded"):
        await provider.structured(REQUEST, ask)
    with pytest.raises(LLMError, match="Overloaded"):
        [x async for x in provider.chat(ChatRequest(turns=[ChatTurn("user", "hi")]), ask)]
    with pytest.raises(LLMError, match="Overloaded"):
        [x async for x in provider.step(_tool_request(), ask)]

    malformed, _ = anthropic(anthropic_message(text='{"label": 1}'))
    with pytest.raises(LLMError, match="didn't answer in the form"):
        await malformed.structured(REQUEST, ask)


async def test_anthropic_without_a_key_says_so(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    for name in [n for n in os.environ if n.startswith("ANTHROPIC_")]:
        monkeypatch.delenv(name)
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path))
    provider = AnthropicProvider("anthropic", ProviderConfig(kind="anthropic"))
    with pytest.raises(LLMError, match="no API key"):
        await provider.structured(REQUEST, spec("anthropic:claude-opus-5-5"))


def test_anthropic_waits_as_long_as_configured() -> None:
    config = ProviderConfig(kind="anthropic", api_key=SecretStr("k"), timeout=1800)
    assert AnthropicProvider("anthropic", config)._client.timeout == 1800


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


async def test_the_answer_limit_goes_in_the_field_the_provider_takes() -> None:
    for preset, field in (("mistral", "max_tokens"), ("openai", "max_completion_tokens")):
        fake = FakeOpenAI(completion())
        config = PRESETS[preset].config(api_key="k")
        provider = OpenAICompatibleProvider(preset, config, client=fake)  # type: ignore[arg-type]
        await provider.structured(REQUEST, spec(f"{preset}:m"))
        assert {k: v for k, v in fake.calls[0].items() if k.startswith("max_")} == {field: 1000}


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
    # 290 tokens of 1,000 allowed: the context was full, not the answer too long.
    provider, _ = openai(openai_sdk.LengthFinishReasonError(completion=completion("length")))
    with pytest.raises(LLMTruncatedError, match="ran out of room after 290 tokens"):
        await provider.structured(REQUEST, spec("local:qwen4:35b-a3b"))


@pytest.mark.parametrize(
    "reply",
    [
        {"json": {"choices": [{"index": 0, "finish_reason": "stop", "message": {"content": '{"label": 1'}}]}},
        {"json": {"error": {"message": "Provider returned error", "code": 502}}},
        {"json": {"choices": []}},
        {"html": "<h1>Not here</h1>"},
    ],
)
async def test_openai_replies_that_cannot_be_read_become_llm_errors(reply: dict[str, Any]) -> None:
    client = openai_sdk.AsyncOpenAI(api_key="k", http_client=replying(httpx2.Response(200, **reply)))
    cfg = ProviderConfig(kind="openai_compatible", base_url="http://x/v1")
    provider = OpenAICompatibleProvider("local", cfg, client=client)
    with pytest.raises(LLMError):
        await provider.structured(REQUEST, spec("local:qwen4"))
    with pytest.raises(LLMError):
        await provider.embed(["text"], "qwen4", 8)


def test_only_the_local_server_waits_longer_than_the_sdk_default() -> None:
    providers = LLMSettings().providers
    assert providers["local"].timeout == 1800
    assert providers["openai"].timeout is None


def test_a_picture_travels_with_its_question_in_each_provider_format() -> None:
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


def _tool_request(steps: Any = ()) -> Any:
    from paprish_llm import Tool, ToolRequest

    find = Tool("find", "Finds things.", {"type": "object", "properties": {"q": {"type": "string"}}})
    return ToolRequest(turns=[ChatTurn("user", "Where is it?")], tools=[find], system="sys", steps=list(steps))


class StreamingAnthropic(FakeAnthropic):
    def __init__(self, message: Any, events: list[Any]) -> None:
        super().__init__(message)
        self._events = events

    @asynccontextmanager
    async def _stream(self, **kwargs: Any) -> Any:
        self.calls.append(kwargs)
        events = self._events

        class Stream:
            def __aiter__(self) -> Any:
                async def gen() -> Any:
                    for e in events:
                        yield e

                return gen()

            async def get_final_message(self) -> Any:
                return message

        message = self._message
        yield Stream()


async def test_anthropic_step_offers_tools_and_returns_calls_with_their_replay() -> None:
    from paprish_llm import ToolResult

    thinking = SimpleNamespace(type="thinking", thinking="hm", signature="sig")
    use = SimpleNamespace(type="tool_use", id="toolu_1", name="find", input={"q": "edge"})
    message = SimpleNamespace(
        model="claude-opus-5-5", stop_reason="tool_use", stop_details=None, content=[thinking, use]
    )
    delta = SimpleNamespace(type="content_block_delta", delta=SimpleNamespace(type="thinking_delta", thinking="hm"))
    fake = StreamingAnthropic(message, [delta])
    provider = AnthropicProvider("anthropic", ProviderConfig(kind="anthropic"), client=fake)  # type: ignore[arg-type]
    out = [x async for x in provider.step(_tool_request(), spec("anthropic:claude-opus-5-5"))]
    step = out[-1]
    assert isinstance(step, Step)
    assert [(c.id, c.name, c.arguments) for c in step.calls] == [("toolu_1", "find", {"q": "edge"})]
    assert step.replay == [thinking, use]
    assert fake.calls[0]["tools"][0]["input_schema"]["properties"] == {"q": {"type": "string"}}

    later = _tool_request([(step, [ToolResult("toolu_1", "nothing found", error=True)])])
    [x async for x in provider.step(later, spec("anthropic:claude-opus-5-5"))]
    _, assistant, results = fake.calls[1]["messages"]
    assert assistant == {"role": "assistant", "content": [thinking, use]}
    assert results["content"] == [
        {"type": "tool_result", "tool_use_id": "toolu_1", "content": "nothing found", "is_error": True}
    ]


async def test_anthropic_step_runs_no_tool_cut_off_by_the_token_cap() -> None:
    use = SimpleNamespace(type="tool_use", id="toolu_1", name="find", input={"q": "ed"})
    message = SimpleNamespace(model="claude-opus-5-5", stop_reason="max_tokens", stop_details=None, content=[use])
    fake = StreamingAnthropic(message, [])
    provider = AnthropicProvider("anthropic", ProviderConfig(kind="anthropic"), client=fake)  # type: ignore[arg-type]
    with pytest.raises(LLMTruncatedError):
        [x async for x in provider.step(_tool_request(), spec("anthropic:claude-opus-5-5"))]


class StreamingOpenAI:
    def __init__(self, chunks: list[Any] | Exception) -> None:
        self.calls: list[dict[str, Any]] = []
        self._chunks = chunks
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self._create))

    async def _create(self, **kwargs: Any) -> Any:
        self.calls.append(kwargs)
        if isinstance(self._chunks, Exception):
            raise self._chunks
        chunks = self._chunks

        async def gen() -> Any:
            for c in chunks:
                yield c

        return gen()


def chunk(content: str | None = None, calls: list[Any] | None = None, finish: str | None = None, **extra: Any) -> Any:
    delta = SimpleNamespace(content=content, refusal=None, tool_calls=calls, model_extra=extra)
    return SimpleNamespace(model="qwen4", choices=[SimpleNamespace(delta=delta, finish_reason=finish)])


def fragment(index: int, id: str | None = None, name: str | None = None, args: str | None = None, **extra: Any) -> Any:
    return SimpleNamespace(index=index, id=id, function=SimpleNamespace(name=name, arguments=args), model_extra=extra)


async def test_openai_step_gathers_tool_calls_streamed_in_pieces() -> None:
    from paprish_llm import ToolResult

    fake = StreamingOpenAI(
        [
            chunk("Looking."),
            chunk(calls=[fragment(0, "c1", "find", '{"q": "ed'), fragment(1, None, "find", "{bad")]),
            chunk(calls=[fragment(0, args='ge"}')], finish="tool_calls"),
        ]
    )
    cfg = ProviderConfig(kind="openai_compatible", base_url="http://x/v1")
    provider = OpenAICompatibleProvider("local", cfg, client=fake)  # type: ignore[arg-type]
    out = [x async for x in provider.step(_tool_request(), spec("local:qwen4"))]
    assert out[0] == "Looking."
    step = out[-1]
    assert isinstance(step, Step)
    assert [(c.id, c.arguments) for c in step.calls] == [("c1", {"q": "edge"}), ("call_1", None)]
    assert fake.calls[0]["tools"][0]["function"]["name"] == "find"

    later = _tool_request([(step, [ToolResult("c1", "two papers"), ToolResult("call_1", "bad input", True)])])
    [x async for x in provider.step(later, spec("local:qwen4"))]
    messages = fake.calls[1]["messages"]
    assert "reasoning_content" not in messages[-3]
    assert messages[-3]["tool_calls"][0] == {
        "id": "c1",
        "type": "function",
        "function": {"name": "find", "arguments": '{"q": "edge"}'},
    }
    assert messages[-2:] == [
        {"role": "tool", "tool_call_id": "c1", "content": "two papers"},
        {"role": "tool", "tool_call_id": "call_1", "content": "bad input"},
    ]


async def test_openai_step_replays_what_the_provider_sent_with_its_calls() -> None:
    signed = {"google": {"thought_signature": "SIG"}}
    chunks = [
        chunk(reasoning_content="Look "),
        chunk(reasoning_content="twice."),
        # Whole calls that share an index are still two calls.
        chunk(calls=[fragment(0, "a", "find", '{"q": "x"}', extra_content=signed)]),
        chunk(calls=[fragment(0, "b", "find", '{"q": "y"}')], finish="tool_calls"),
    ]
    provider = OpenAICompatibleProvider(
        "deepseek",
        ProviderConfig(kind="openai_compatible"),
        client=StreamingOpenAI(chunks),  # type: ignore[arg-type]
    )
    step = [x async for x in provider.step(_tool_request(), spec("deepseek:m"))][-1]
    assert isinstance(step, Step)
    assert [(c.id, c.arguments) for c in step.calls] == [("a", {"q": "x"}), ("b", {"q": "y"})]
    assert step.replay["reasoning_content"] == "Look twice."
    first, second = step.replay["tool_calls"]
    assert first["extra_content"] == signed
    assert "extra_content" not in second


async def test_openai_step_says_when_the_server_will_not_take_tools() -> None:
    from paprish_llm import ToolsUnsupportedError

    response = httpx2.Response(400, request=httpx2.Request("POST", "http://x/v1"))
    error = openai_sdk.BadRequestError("this model does not support tools", response=response, body=None)
    fake = StreamingOpenAI(error)
    cfg = ProviderConfig(kind="openai_compatible", base_url="http://x/v1")
    provider = OpenAICompatibleProvider("local", cfg, client=fake)  # type: ignore[arg-type]
    with pytest.raises(ToolsUnsupportedError):
        [x async for x in provider.step(_tool_request(), spec("local:qwen4"))]

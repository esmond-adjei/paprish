import contextlib
from collections.abc import AsyncIterator
from typing import Any

import httpx2
from anthropic import NOT_GIVEN, AnthropicError, AsyncAnthropic, omit, transform_schema
from pydantic import BaseModel, ValidationError

from paprish_llm.config import ProviderConfig
from paprish_llm.types import (
    ChatRequest,
    LLMError,
    LLMRefusalError,
    LLMResult,
    StageSpec,
    Step,
    StructuredRequest,
    Thought,
    ToolCall,
    ToolRequest,
    Usage,
    image_parts,
    truncated,
)

FALLBACK_BETA = "server-side-fallback-2026-07-01"
# Models that accept server-side refusal fallbacks with `fallbacks="default"`.
FALLBACK_MODELS = frozenset(
    {
        "claude-fable-5-2",
        "claude-fable-5-1",
        "claude-fable-5",
        "claude-mythos-5-2",
        "claude-mythos-5-1",
        "claude-opus-5-6",
        "claude-opus-5-5",
        "claude-opus-5",
        "claude-sonnet-5-6",
        "claude-sonnet-5-5",
    }
)
# Models that refuse adaptive thinking or effort; prefixes, as the listed ids end in a date.
NO_ADAPTIVE = ("claude-opus-4-5", "claude-haiku-4-5")
NO_EFFORT = ("claude-haiku-4-5",)

SUMMARIZED = {"type": "adaptive", "display": "summarized"}


def build_messages(request: StructuredRequest[Any]) -> list[dict[str, Any]]:
    content: list[dict[str, Any]] = []
    if request.document is not None:
        content.append({"type": "text", "text": request.document, "cache_control": {"type": "ephemeral"}})
    content.append({"type": "text", "text": request.instructions})
    return [{"role": "user", "content": content}]


def build_chat(request: ChatRequest) -> list[dict[str, Any]]:
    messages: list[dict[str, Any]] = []
    for i, turn in enumerate(request.turns):
        content: list[dict[str, Any]] = []
        if i == 0 and request.document is not None:
            content.append({"type": "text", "text": request.document, "cache_control": {"type": "ephemeral"}})
        for url in turn.images:
            media, data = image_parts(url)
            content.append({"type": "image", "source": {"type": "base64", "media_type": media, "data": data}})
        content.append({"type": "text", "text": turn.content})
        messages.append({"role": turn.role, "content": content})
    return messages


def build_steps(request: ToolRequest) -> list[dict[str, Any]]:
    """The conversation, then each earlier step replayed with its thinking and its tool results."""
    messages = build_chat(ChatRequest(turns=request.turns))
    for step, results in request.steps:
        messages.append({"role": "assistant", "content": step.replay})
        messages.append(
            {
                "role": "user",
                "content": [
                    {"type": "tool_result", "tool_use_id": r.call_id, "content": r.content, "is_error": r.error}
                    for r in results
                ],
            }
        )
    return messages


def _piece(event: Any) -> str | Thought | None:
    if event.type != "content_block_delta":
        return None
    if event.delta.type == "thinking_delta":
        return Thought(event.delta.thinking)
    return event.delta.text if event.delta.type == "text_delta" else None


def _check(message: Any, spec: StageSpec) -> None:
    if message.stop_reason == "refusal":
        raise LLMRefusalError(message.model, getattr(message.stop_details, "category", None))
    if message.stop_reason == "max_tokens":
        raise truncated(message.model, spec.max_tokens)


class AnthropicProvider:
    """Native SDK so caching, effort, refusal fallbacks and batches keep working."""

    def __init__(self, name: str, config: ProviderConfig, client: AsyncAnthropic | None = None) -> None:
        self.name = name
        self._client = client or AsyncAnthropic(
            api_key=config.key(), base_url=config.base_url, timeout=config.timeout or NOT_GIVEN
        )
        # The SDK also signs in from the environment, so a missing key alone is no failure.
        self._signed_in = client is not None or any(
            (self._client.api_key, self._client.auth_token, self._client.credentials)
        )

    @contextlib.asynccontextmanager
    async def _stream(
        self, spec: StageSpec, thinking: dict[str, Any], output: dict[str, Any] | None = None, **request: Any
    ) -> AsyncIterator[Any]:
        if not self._signed_in:
            raise LLMError(f"{self.name} has no API key. Add one in Settings.")
        model = spec.ref.model
        fallback = model in FALLBACK_MODELS
        effort = {} if model.startswith(NO_EFFORT) else {"effort": spec.effort}
        try:
            async with self._client.beta.messages.stream(
                model=model,
                max_tokens=spec.max_tokens,
                thinking=omit if model.startswith(NO_ADAPTIVE) else thinking,  # type: ignore[arg-type]
                output_config={**effort, **(output or {})} or omit,  # type: ignore[arg-type]
                betas=[FALLBACK_BETA] if fallback else omit,
                fallbacks="default" if fallback else omit,
                **request,
            ) as stream:
                yield stream
        # The SDK lets a dropped stream through as httpx2's error, and a tool call it cannot parse as ValueError.
        except (AnthropicError, httpx2.HTTPError, ValueError) as e:
            raise LLMError(f"{self.name}: {e}") from e

    async def structured[T: BaseModel](self, request: StructuredRequest[T], spec: StageSpec) -> LLMResult[T]:
        # Parsed here, not by the SDK: it parses before the stop reason arrives, so a cut-off answer looks malformed.
        async with self._stream(
            spec,
            {"type": "adaptive"},
            {"format": {"type": "json_schema", "schema": transform_schema(request.output)}},
            system=request.system or "",
            messages=build_messages(request),
        ) as stream:
            message = await stream.get_final_message()
        _check(message, spec)
        # After a fallback, an earlier block may hold the first model's unfinished answer.
        text = next((b.text for b in reversed(message.content) if b.type == "text"), None)
        if text is None:
            raise LLMError(f"{message.model} returned no structured output (stop_reason={message.stop_reason})")
        try:
            output = request.output.model_validate_json(text)
        except ValidationError as e:
            raise LLMError(f"{message.model} didn't answer in the form Paprish needs") from e

        u = message.usage
        return LLMResult(
            output=output,
            served_by=f"{self.name}:{message.model}",
            usage=Usage(
                input_tokens=u.input_tokens,
                output_tokens=u.output_tokens,
                cache_read_tokens=u.cache_read_input_tokens or 0,
                cache_write_tokens=u.cache_creation_input_tokens or 0,
            ),
        )

    async def chat(self, request: ChatRequest, spec: StageSpec) -> AsyncIterator[str | Thought]:
        async with self._stream(spec, SUMMARIZED, system=request.system or "", messages=build_chat(request)) as stream:
            async for event in stream:
                if piece := _piece(event):
                    yield piece
            message = await stream.get_final_message()
        _check(message, spec)

    async def step(self, request: ToolRequest, spec: StageSpec) -> AsyncIterator[str | Thought | Step]:
        tools = [{"name": t.name, "description": t.description, "input_schema": t.parameters} for t in request.tools]
        async with self._stream(
            spec, SUMMARIZED, system=request.system or "", messages=build_steps(request), tools=tools
        ) as stream:
            async for event in stream:
                if piece := _piece(event):
                    yield piece
            message = await stream.get_final_message()
        # Checked before any call runs: a refusal or the token cap can cut a tool call off mid-input.
        _check(message, spec)
        calls = tuple(
            ToolCall(b.id, b.name, b.input if isinstance(b.input, dict) else None, raw=str(b.input))
            for b in message.content
            if b.type == "tool_use"
        )
        text = "".join(b.text for b in message.content if b.type == "text")
        yield Step(text, calls, replay=message.content)

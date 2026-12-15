from collections.abc import AsyncIterator
from typing import Any

from anthropic import AsyncAnthropic, omit
from pydantic import BaseModel

from paprish_llm.config import ProviderConfig
from paprish_llm.types import (
    ChatRequest,
    LLMError,
    LLMRefusalError,
    LLMResult,
    LLMTruncatedError,
    StageSpec,
    Step,
    StructuredRequest,
    Thought,
    ToolCall,
    ToolRequest,
    Usage,
    image_parts,
)

FALLBACK_BETA = "server-side-fallback-2026-07-01"
# Models that accept server-side refusal fallbacks with `fallbacks="default"`.
FALLBACK_MODELS = frozenset({"claude-opus-5-5", "claude-opus-5", "claude-fable-5-2", "claude-fable-5-1"})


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


class AnthropicProvider:
    """Native SDK so caching, effort, refusal fallbacks and batches keep working."""

    def __init__(self, name: str, config: ProviderConfig, client: AsyncAnthropic | None = None) -> None:
        self.name = name
        key = config.key()
        self._client = client or AsyncAnthropic(api_key=key, base_url=config.base_url)

    async def structured[T: BaseModel](self, request: StructuredRequest[T], spec: StageSpec) -> LLMResult[T]:
        fallback = spec.ref.model in FALLBACK_MODELS
        async with self._client.beta.messages.stream(
            model=spec.ref.model,
            max_tokens=spec.max_tokens,
            system=request.system or "",
            messages=build_messages(request),  # type: ignore[arg-type]
            output_format=request.output,
            thinking={"type": "adaptive"},
            output_config={"effort": spec.effort},
            betas=[FALLBACK_BETA] if fallback else omit,
            fallbacks="default" if fallback else omit,
        ) as stream:
            message = await stream.get_final_message()

        if message.stop_reason == "refusal":
            details = message.stop_details
            raise LLMRefusalError(message.model, getattr(details, "category", None))
        if message.stop_reason == "max_tokens":
            raise LLMTruncatedError(f"{message.model} hit max_tokens={spec.max_tokens}")
        if message.parsed_output is None:
            raise LLMError(f"{message.model} returned no structured output (stop_reason={message.stop_reason})")

        u = message.usage
        return LLMResult(
            output=message.parsed_output,
            served_by=f"{self.name}:{message.model}",
            usage=Usage(
                input_tokens=u.input_tokens,
                output_tokens=u.output_tokens,
                cache_read_tokens=u.cache_read_input_tokens or 0,
                cache_write_tokens=u.cache_creation_input_tokens or 0,
            ),
        )

    async def chat(self, request: ChatRequest, spec: StageSpec) -> AsyncIterator[str | Thought]:
        fallback = spec.ref.model in FALLBACK_MODELS
        async with self._client.beta.messages.stream(
            model=spec.ref.model,
            max_tokens=spec.max_tokens,
            system=request.system or "",
            messages=build_chat(request),  # type: ignore[arg-type]
            thinking={"type": "adaptive", "display": "summarized"},
            output_config={"effort": spec.effort},
            betas=[FALLBACK_BETA] if fallback else omit,
            fallbacks="default" if fallback else omit,
        ) as stream:
            async for event in stream:
                if event.type != "content_block_delta":
                    continue
                if event.delta.type == "thinking_delta":
                    yield Thought(event.delta.thinking)
                elif event.delta.type == "text_delta":
                    yield event.delta.text
            message = await stream.get_final_message()
        if message.stop_reason == "refusal":
            raise LLMRefusalError(message.model, getattr(message.stop_details, "category", None))
        if message.stop_reason == "max_tokens":
            raise LLMTruncatedError(f"{message.model} hit max_tokens={spec.max_tokens}")

    async def step(self, request: ToolRequest, spec: StageSpec) -> AsyncIterator[str | Thought | Step]:
        fallback = spec.ref.model in FALLBACK_MODELS
        tools = [{"name": t.name, "description": t.description, "input_schema": t.parameters} for t in request.tools]
        async with self._client.beta.messages.stream(
            model=spec.ref.model,
            max_tokens=spec.max_tokens,
            system=request.system or "",
            messages=build_steps(request),  # type: ignore[arg-type]
            tools=tools,  # type: ignore[arg-type]
            thinking={"type": "adaptive", "display": "summarized"},
            output_config={"effort": spec.effort},
            betas=[FALLBACK_BETA] if fallback else omit,
            fallbacks="default" if fallback else omit,
        ) as stream:
            async for event in stream:
                if event.type != "content_block_delta":
                    continue
                if event.delta.type == "thinking_delta":
                    yield Thought(event.delta.thinking)
                elif event.delta.type == "text_delta":
                    yield event.delta.text
            message = await stream.get_final_message()
        # Checked before any call runs: a refusal or the token cap can cut a tool call off mid-input.
        if message.stop_reason == "refusal":
            raise LLMRefusalError(message.model, getattr(message.stop_details, "category", None))
        if message.stop_reason == "max_tokens":
            raise LLMTruncatedError(f"{message.model} hit max_tokens={spec.max_tokens}")
        calls = tuple(
            ToolCall(b.id, b.name, b.input if isinstance(b.input, dict) else None, raw=str(b.input))
            for b in message.content
            if b.type == "tool_use"
        )
        text = "".join(b.text for b in message.content if b.type == "text")
        yield Step(text, calls, replay=message.content)

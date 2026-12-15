from collections.abc import AsyncIterator
from typing import Any, Literal, cast

from openai import NOT_GIVEN, AsyncOpenAI, AsyncStream, LengthFinishReasonError, OpenAIError
from openai.types.chat import ChatCompletionChunk
from pydantic import BaseModel

from paprish_llm.config import ProviderConfig
from paprish_llm.types import (
    ChatRequest,
    Effort,
    LLMError,
    LLMRefusalError,
    LLMResult,
    LLMTruncatedError,
    StageSpec,
    StructuredRequest,
    Thought,
    Usage,
)

_REASONING: dict[Effort, Literal["low", "medium", "high"]] = {
    "low": "low",
    "medium": "medium",
    "high": "high",
    "xhigh": "high",
    "max": "high",
}


def build_messages(request: StructuredRequest[Any]) -> list[dict[str, str]]:
    messages = []
    if request.system:
        messages.append({"role": "system", "content": request.system})
    if request.document is not None:
        messages.append({"role": "user", "content": request.document})
    messages.append({"role": "user", "content": request.instructions})
    return messages


def build_chat(request: ChatRequest) -> list[dict[str, Any]]:
    messages: list[dict[str, Any]] = []
    if request.system:
        messages.append({"role": "system", "content": request.system})
    if request.document is not None:
        messages.append({"role": "user", "content": request.document})
    for t in request.turns:
        if not t.images:
            messages.append({"role": t.role, "content": t.content})
            continue
        pictures = [{"type": "image_url", "image_url": {"url": url}} for url in t.images]
        messages.append({"role": t.role, "content": [{"type": "text", "text": t.content}, *pictures]})
    return messages


class OpenAICompatibleProvider:
    """OpenAI, Ollama, OpenRouter, vLLM and any other server speaking the chat completions API."""

    def __init__(self, name: str, config: ProviderConfig, client: AsyncOpenAI | None = None) -> None:
        self.name = name
        self._reasoning = config.reasoning_effort
        key = config.key()
        # Local servers ignore the key, but the SDK refuses to start without one.
        self._client = client or AsyncOpenAI(
            api_key=key or "unused", base_url=config.base_url, timeout=config.timeout or NOT_GIVEN
        )

    async def embed(self, texts: list[str], model: str, dimensions: int) -> list[list[float]]:
        try:
            out = await self._client.embeddings.create(model=model, input=texts, dimensions=dimensions)
        except OpenAIError as exc:
            raise LLMError(f"{self.name} could not embed: {exc}") from exc
        return [d.embedding for d in sorted(out.data, key=lambda d: d.index)]

    async def structured[T: BaseModel](self, request: StructuredRequest[T], spec: StageSpec) -> LLMResult[T]:
        extra: dict[str, Any] = {"reasoning_effort": _REASONING[spec.effort]} if self._reasoning else {}
        try:
            completion = await self._client.chat.completions.parse(
                model=spec.ref.model,
                messages=build_messages(request),  # type: ignore[arg-type]
                response_format=request.output,
                max_completion_tokens=spec.max_tokens,
                **extra,
            )
        except LengthFinishReasonError as e:
            raise LLMTruncatedError(f"{spec.ref.model} hit max_tokens={spec.max_tokens}") from e
        except OpenAIError as e:
            raise LLMError(f"{self.name}: {e}") from e
        choice = completion.choices[0]
        if choice.message.refusal:
            raise LLMRefusalError(completion.model)
        if choice.finish_reason == "length":
            raise LLMTruncatedError(f"{completion.model} hit max_tokens={spec.max_tokens}")
        if choice.message.parsed is None:
            raise LLMError(f"{completion.model} returned no structured output (finish_reason={choice.finish_reason})")

        u = completion.usage
        cached = (u.prompt_tokens_details.cached_tokens or 0) if u and u.prompt_tokens_details else 0
        return LLMResult(
            output=choice.message.parsed,
            served_by=f"{self.name}:{completion.model}",
            usage=Usage(
                input_tokens=u.prompt_tokens if u else 0,
                output_tokens=u.completion_tokens if u else 0,
                cache_read_tokens=cached,
            ),
        )

    async def chat(self, request: ChatRequest, spec: StageSpec) -> AsyncIterator[str | Thought]:
        extra: dict[str, Any] = {"reasoning_effort": _REASONING[spec.effort]} if self._reasoning else {}
        finish = None
        model = spec.ref.model
        try:
            stream = cast(
                AsyncStream[ChatCompletionChunk],
                await self._client.chat.completions.create(
                    model=spec.ref.model,
                    messages=build_chat(request),  # type: ignore[arg-type]
                    max_completion_tokens=spec.max_tokens,
                    stream=True,
                    **extra,
                ),
            )
            async for chunk in stream:
                model = chunk.model or model
                if not chunk.choices:
                    continue
                choice = chunk.choices[0]
                if choice.delta.refusal:
                    raise LLMRefusalError(model)
                # Not in the OpenAI types: Ollama and vLLM stream reasoning as an extra delta field.
                extra = choice.delta.model_extra or {}
                reasoning = extra.get("reasoning") or extra.get("reasoning_content")
                if isinstance(reasoning, str) and reasoning:
                    yield Thought(reasoning)
                if choice.delta.content:
                    yield choice.delta.content
                finish = choice.finish_reason or finish
        except OpenAIError as e:
            raise LLMError(f"{self.name}: {e}") from e
        if finish == "length":
            raise LLMTruncatedError(f"{model} hit max_tokens={spec.max_tokens}")

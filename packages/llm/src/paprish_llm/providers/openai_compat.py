import os
from typing import Any, Literal

from openai import AsyncOpenAI
from pydantic import BaseModel

from paprish_llm.config import ProviderConfig
from paprish_llm.types import (
    Effort,
    LLMError,
    LLMRefusalError,
    LLMResult,
    LLMTruncatedError,
    StageSpec,
    StructuredRequest,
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


class OpenAICompatibleProvider:
    """OpenAI, Ollama, OpenRouter, vLLM and any other server speaking the chat completions API."""

    def __init__(self, name: str, config: ProviderConfig, client: AsyncOpenAI | None = None) -> None:
        self.name = name
        self._reasoning = config.reasoning_effort
        key = os.environ.get(config.api_key_env) if config.api_key_env else None
        # Local servers ignore the key, but the SDK refuses to start without one.
        self._client = client or AsyncOpenAI(api_key=key or "unused", base_url=config.base_url)

    async def structured[T: BaseModel](self, request: StructuredRequest[T], spec: StageSpec) -> LLMResult[T]:
        extra: dict[str, Any] = {"reasoning_effort": _REASONING[spec.effort]} if self._reasoning else {}
        completion = await self._client.chat.completions.parse(
            model=spec.ref.model,
            messages=build_messages(request),  # type: ignore[arg-type]
            response_format=request.output,
            max_completion_tokens=spec.max_tokens,
            **extra,
        )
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

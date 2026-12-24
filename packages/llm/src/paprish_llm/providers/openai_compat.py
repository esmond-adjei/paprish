import json
from collections.abc import AsyncIterator
from typing import Any, Literal, cast

from openai import NOT_GIVEN, AsyncOpenAI, AsyncStream, BadRequestError, LengthFinishReasonError, OpenAIError
from openai.types.chat import ChatCompletionChunk
from pydantic import BaseModel, ValidationError

from paprish_llm.config import ProviderConfig
from paprish_llm.types import (
    ChatRequest,
    Effort,
    LLMError,
    LLMRefusalError,
    LLMResult,
    StageSpec,
    Step,
    StructuredRequest,
    Thought,
    ToolCall,
    ToolRequest,
    ToolsUnsupportedError,
    Usage,
    truncated,
)

_REASONING: dict[Effort, Literal["low", "medium", "high"]] = {
    "low": "low",
    "medium": "medium",
    "high": "high",
    "xhigh": "high",
    "max": "high",
}


# What the SDK lets through when a 200 reply is not the JSON it expects, such as a gateway's error page.
UNREADABLE = (ValueError, TypeError, AttributeError)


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


def build_steps(request: ToolRequest) -> list[dict[str, Any]]:
    messages = build_chat(ChatRequest(turns=request.turns, system=request.system))
    for step, results in request.steps:
        messages.append(step.replay)
        messages += [{"role": "tool", "tool_call_id": r.call_id, "content": r.content} for r in results]
    return messages


def _call(index: int, part: dict[str, Any]) -> ToolCall:
    raw = part["arguments"] or "{}"
    try:
        args = json.loads(raw)
    except json.JSONDecodeError:
        args = None
    # Some local servers send no id; the replay only needs one that matches its result.
    return ToolCall(part["id"] or f"call_{index}", part["name"], args if isinstance(args, dict) else None, raw=raw)


class OpenAICompatibleProvider:
    """OpenAI, Ollama, OpenRouter, vLLM and any other server speaking the chat completions API."""

    def __init__(self, name: str, config: ProviderConfig, client: AsyncOpenAI | None = None) -> None:
        self.name = name
        self._reasoning = config.reasoning_effort
        self._limit_field = config.limit_field
        key = config.key()
        # Local servers ignore the key, but the SDK refuses to start without one.
        self._client = client or AsyncOpenAI(
            api_key=key or "unused", base_url=config.base_url, timeout=config.timeout or NOT_GIVEN
        )

    def _options(self, spec: StageSpec) -> dict[str, Any]:
        options: dict[str, Any] = {self._limit_field: spec.max_tokens}
        if self._reasoning:
            options["reasoning_effort"] = _REASONING[spec.effort]
        return options

    async def embed(self, texts: list[str], model: str, dimensions: int) -> list[list[float]]:
        try:
            out = await self._client.embeddings.create(model=model, input=texts, dimensions=dimensions)
        except OpenAIError as exc:
            raise LLMError(f"{self.name} could not embed: {exc}") from exc
        except UNREADABLE as exc:
            raise LLMError(f"{self.name} sent no embeddings back") from exc
        return [d.embedding for d in sorted(out.data, key=lambda d: d.index)]

    async def structured[T: BaseModel](self, request: StructuredRequest[T], spec: StageSpec) -> LLMResult[T]:
        try:
            completion = await self._client.chat.completions.parse(
                model=spec.ref.model,
                messages=build_messages(request),  # type: ignore[arg-type]
                response_format=request.output,
                **self._options(spec),
            )
        except LengthFinishReasonError as e:
            usage = e.completion.usage
            raise truncated(spec.ref.model, spec.max_tokens, usage.completion_tokens if usage else None) from e
        except OpenAIError as e:
            raise LLMError(f"{self.name}: {e}") from e
        except ValidationError as e:
            raise LLMError(f"{spec.ref.model} didn't answer in the form Paprish needs") from e
        except UNREADABLE as e:
            raise LLMError(f"{self.name} sent a reply with no answer in it") from e
        if not completion.choices:
            raise LLMError(f"{self.name} sent a reply with no answer in it")
        choice = completion.choices[0]
        if choice.message.refusal:
            raise LLMRefusalError(completion.model)
        if choice.finish_reason == "length":
            usage = completion.usage
            raise truncated(completion.model, spec.max_tokens, usage.completion_tokens if usage else None)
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
        finish = None
        model = spec.ref.model
        try:
            stream = cast(
                AsyncStream[ChatCompletionChunk],
                await self._client.chat.completions.create(
                    model=spec.ref.model,
                    messages=build_chat(request),  # type: ignore[arg-type]
                    stream=True,
                    **self._options(spec),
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
            raise truncated(model, spec.max_tokens)

    async def step(self, request: ToolRequest, spec: StageSpec) -> AsyncIterator[str | Thought | Step]:
        tools = [
            {"type": "function", "function": {"name": t.name, "description": t.description, "parameters": t.parameters}}
            for t in request.tools
        ]
        finish = None
        model = spec.ref.model
        text: list[str] = []
        parts: list[dict[str, Any]] = []
        latest: dict[int, dict[str, Any]] = {}
        reasoned: list[str] = []
        try:
            stream = cast(
                AsyncStream[ChatCompletionChunk],
                await self._client.chat.completions.create(
                    model=spec.ref.model,
                    messages=build_steps(request),  # type: ignore[arg-type]
                    tools=tools,  # type: ignore[arg-type]
                    stream=True,
                    **self._options(spec),
                ),
            )
            async for chunk in stream:
                model = chunk.model or model
                if not chunk.choices:
                    continue
                choice = chunk.choices[0]
                if choice.delta.refusal:
                    raise LLMRefusalError(model)
                more = choice.delta.model_extra or {}
                reasoning = more.get("reasoning") or more.get("reasoning_content")
                if isinstance(reasoning, str) and reasoning:
                    yield Thought(reasoning)
                if isinstance(more.get("reasoning_content"), str):
                    reasoned.append(more["reasoning_content"])
                if choice.delta.content:
                    text.append(choice.delta.content)
                    yield choice.delta.content
                for tc in choice.delta.tool_calls or []:
                    part = latest.get(tc.index)
                    # Some servers send whole calls that all have index 0; only a new id and name tell them apart.
                    another = part and part["id"] and tc.id not in (None, "", part["id"])
                    if part is None or (another and tc.function and tc.function.name):
                        part = latest[tc.index] = {"id": "", "name": "", "arguments": "", "extra": None}
                        parts.append(part)
                    part["id"] = part["id"] or tc.id or ""
                    part["extra"] = (tc.model_extra or {}).get("extra_content") or part["extra"]
                    if tc.function:
                        part["name"] += tc.function.name or ""
                        part["arguments"] += tc.function.arguments or ""
                finish = choice.finish_reason or finish
        except BadRequestError as e:
            if "tool" in str(e).lower():
                raise ToolsUnsupportedError(f"{self.name}: {e}") from e
            raise LLMError(f"{self.name}: {e}") from e
        except OpenAIError as e:
            raise LLMError(f"{self.name}: {e}") from e
        if finish == "length":
            raise truncated(model, spec.max_tokens)
        calls = tuple(_call(i, part) for i, part in enumerate(parts))
        replay: dict[str, Any] = {"role": "assistant", "content": "".join(text) or None}
        # DeepSeek and Gemini refuse the next step without what they sent here; strict servers refuse it unasked.
        if reasoned:
            replay["reasoning_content"] = "".join(reasoned)
        if calls:
            replay["tool_calls"] = [
                {"id": c.id, "type": "function", "function": {"name": c.name, "arguments": c.raw}}
                | ({"extra_content": part["extra"]} if part["extra"] else {})
                for c, part in zip(calls, parts, strict=True)
            ]
        yield Step("".join(text), calls, replay=replay)

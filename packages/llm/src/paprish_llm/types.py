from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any, Literal, Protocol, runtime_checkable

from pydantic import BaseModel

Effort = Literal["low", "medium", "high", "xhigh", "max"]


class Stage(StrEnum):
    TERMS = "terms"
    SECTION = "section"
    SYNTHESIS = "synthesis"
    REFERENCES = "references"
    VERIFY = "verify"
    CHAT = "chat"
    EVAL = "eval"


@dataclass(frozen=True)
class ModelRef:
    """`provider:model`. Only the first colon splits, so `local:qwen4:35b-a3b` keeps its tag."""

    provider: str
    model: str

    @classmethod
    def parse(cls, value: str) -> ModelRef:
        provider, sep, model = value.partition(":")
        if not sep or not provider or not model:
            raise ValueError(f"model must look like 'provider:model', got {value!r}")
        return cls(provider, model)

    def __str__(self) -> str:
        return f"{self.provider}:{self.model}"


@dataclass(frozen=True)
class StageSpec:
    stage: Stage
    ref: ModelRef
    effort: Effort
    max_tokens: int


@dataclass(frozen=True)
class StructuredRequest[T: BaseModel]:
    """`document` goes first and must stay byte-identical across calls so providers can cache it."""

    instructions: str
    output: type[T]
    document: str | None = None
    system: str | None = None


@dataclass(frozen=True)
class ChatTurn:
    role: Literal["user", "assistant"]
    content: str
    images: tuple[str, ...] = ()
    """PNG or JPEG data URLs shown with the text."""


def image_parts(url: str) -> tuple[str, str]:
    """The media type and base64 data of a data URL."""
    head, _, data = url.partition(",")
    return head.removeprefix("data:").removesuffix(";base64"), data


@dataclass(frozen=True)
class Thought:
    """A piece of the model's reasoning, streamed apart from its answer."""

    text: str


@dataclass(frozen=True)
class ChatRequest:
    """A conversation answered as streamed text; the document leads the first turn so providers can cache it."""

    turns: list[ChatTurn]
    document: str | None = None
    system: str | None = None


@dataclass(frozen=True)
class Tool:
    name: str
    description: str
    parameters: dict[str, Any]
    """JSON schema of the arguments."""


@dataclass(frozen=True)
class ToolCall:
    id: str
    name: str
    arguments: dict[str, Any] | None
    """None when the model's arguments were not a JSON object; `raw` holds what it sent."""
    raw: str = ""


@dataclass(frozen=True)
class ToolResult:
    call_id: str
    content: str
    error: bool = False


@dataclass(frozen=True)
class Step:
    """One model turn in a tool loop: its text, the tools it called, and what the provider needs replayed."""

    text: str
    calls: tuple[ToolCall, ...]
    replay: Any = None


@dataclass(frozen=True)
class ToolRequest:
    """A conversation with tools on offer; `steps` holds this question's earlier turns and their results."""

    turns: list[ChatTurn]
    tools: list[Tool]
    system: str | None = None
    steps: list[tuple[Step, list[ToolResult]]] = field(default_factory=list)


@dataclass(frozen=True)
class Usage:
    input_tokens: int = 0
    output_tokens: int = 0
    cache_read_tokens: int = 0
    cache_write_tokens: int = 0


@dataclass(frozen=True)
class LLMResult[T: BaseModel]:
    output: T
    served_by: str
    usage: Usage = field(default_factory=Usage)


class LLMError(Exception):
    pass


class LLMRefusalError(LLMError):
    def __init__(self, model: str, category: str | None = None) -> None:
        super().__init__(f"{model} declined the request (category: {category or 'unknown'})")
        self.category = category


class LLMTruncatedError(LLMError):
    pass


def truncated(model: str, limit: int, written: int | None = None) -> LLMTruncatedError:
    """An answer cut off well short of `limit` means the context was full, which only its server can change."""
    if written is not None and written < limit * 0.9:
        return LLMTruncatedError(
            f"{model} ran out of room after {written:,} tokens. Raise the context length on the model's server"
        )
    return LLMTruncatedError(f"{model} didn't finish within {limit:,} tokens. Try again, or choose another model")


class ToolsUnsupportedError(LLMError):
    """The model or its server refused a request that offered tools."""


class Provider(Protocol):
    name: str

    async def structured[T: BaseModel](self, request: StructuredRequest[T], spec: StageSpec) -> LLMResult[T]: ...

    def chat(self, request: ChatRequest, spec: StageSpec) -> AsyncIterator[str | Thought]:
        """Yields reasoning and answer as written; raises LLMRefusalError or LLMTruncatedError at the end."""
        ...


@runtime_checkable
class ToolProvider(Protocol):
    def step(self, request: ToolRequest, spec: StageSpec) -> AsyncIterator[str | Thought | Step]:
        """Yields reasoning and text as written, then the whole Step last."""
        ...

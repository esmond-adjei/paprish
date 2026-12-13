from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Literal, Protocol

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


class Provider(Protocol):
    name: str

    async def structured[T: BaseModel](self, request: StructuredRequest[T], spec: StageSpec) -> LLMResult[T]: ...

    def chat(self, request: ChatRequest, spec: StageSpec) -> AsyncIterator[str | Thought]:
        """Yields reasoning and answer as written; raises LLMRefusalError or LLMTruncatedError at the end."""
        ...

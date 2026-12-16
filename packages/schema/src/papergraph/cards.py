"""Questions that test what the reader kept of a paper, and what they remember of each."""

from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import Field

from papergraph.base import Strict
from papergraph.graph import EdgeType, NodeType, SourceSpan

type CardKind = Literal["redacted", "result", "figure", "link", "forgery", "defend", "term", "versus", "own"]
type Sureness = Literal["guess", "think", "certain"]


class CardFigure(Strict):
    id: str
    label: str
    page: int = Field(ge=1)
    caption: str | None = None


class CardPicture(Strict):
    """A figure or table that a card, or the sentence behind it, names."""

    figure: CardFigure
    after: bool = Field(description="Shown only once answered, as it may give the answer away")


class CardEnd(Strict):
    id: str
    label: str
    type: NodeType


class CardLink(Strict):
    """Two topics and what joins them, one of them left for the reader to name."""

    source: CardEnd
    target: CardEnd
    relation: EdgeType
    blank: Literal["source", "target"]


class CardForgery(Strict):
    choice: int = Field(ge=0, description="Which of the choices was altered")
    was: str = Field(description="The paper's own words")
    now: str = Field(description="What they were changed to")


class CardPaper(Strict):
    id: str
    title: str


class CardMemory(Strict):
    box: int = Field(ge=0, description="How many steps apart its reviews have grown")
    due: date
    last: date
    sure: Sureness
    correct: bool


class CardBody(Strict):
    kind: CardKind
    prompt: str
    answer: str
    accept: list[str] = Field(default_factory=list, description="Other typed answers that count")
    choices: list[str] = Field(default_factory=list, description="Empty when the answer is typed or recalled")
    passage: str | None = Field(default=None, description="The sentence the answer is inked out of")
    why: str | None = Field(default=None, description="May cite sentences, as in [s0040]")
    cites: list[SourceSpan] = Field(default_factory=list, description="The sentences `why` cites")
    bylines: dict[str, str] = Field(
        default_factory=dict, description="Who wrote the cited works among the choices and topics, by name"
    )
    points: list[str] = Field(default_factory=list, description="What a good defence says")
    spans: list[SourceSpan] = Field(default_factory=list)
    figure: CardFigure | None = None
    link: CardLink | None = None
    forgery: CardForgery | None = None
    picture: str | None = Field(default=None, description="API path of a picture the reader cut out")


class Card(CardBody):
    id: str
    paper: CardPaper
    by: Literal["map", "model", "reader"] = Field(description="Where it came from")
    rivals: list[CardPaper] = Field(default_factory=list, description="The papers to tell apart, for versus")
    memory: CardMemory | None = Field(default=None, description="Null until first answered")
    pictures: list[CardPicture] = Field(default_factory=list)
    archived: bool = Field(default=False, description="Kept in the list but not asked")


class Deck(Strict):
    cards: list[Card] = Field(description="In the order to ask them; those due come first")
    written: bool = Field(description="A model has written questions for this paper")
    daily: list[Card] = Field(default_factory=list, description="Those only the daily cards ask")
    archived: list[Card] = Field(default_factory=list)


class CardIn(Strict):
    """A card the reader makes."""

    prompt: str = Field(min_length=1, max_length=500)
    answer: str = Field(default="", max_length=6000)
    spans: list[SourceSpan] = Field(default_factory=list)
    picture: str | None = Field(default=None, max_length=300)


class CardEdit(Strict):
    """What to change in a card; what is left out stays."""

    prompt: str | None = Field(default=None, min_length=1, max_length=1000)
    answer: str | None = Field(default=None, max_length=6000)
    accept: list[str] | None = None
    choices: list[str] | None = Field(default=None, description="The answer among them")
    points: list[str] | None = None
    why: str | None = Field(default=None, max_length=6000)
    archived: bool | None = None


class CardAnswer(Strict):
    day: date = Field(description="The reader's own calendar day")
    sure: Sureness
    correct: bool
    daily: bool = False


class DefenceIn(Strict):
    text: str = Field(min_length=1, max_length=6000)


class Defence(Strict):
    verdict: Literal["strong", "fair", "weak"]
    reply: str
    covered: list[bool] = Field(description="For each of the card's points, whether the defence made it")


class DailyCards(Strict):
    done: int = Field(ge=0, description="Answered today")
    cards: list[Card] = Field(description="Those left for today")


class Judgement(Strict):
    """How often the reader was right at one level of sureness."""

    sure: Sureness
    asked: int = Field(ge=0)
    right: int = Field(ge=0)

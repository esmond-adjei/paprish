"""Plays the reviewer: judges a reader's defence of the paper against what the paper says."""

from typing import Literal

from pydantic import BaseModel, Field

from papergraph import CardBody, Defence
from paprish_llm import ModelSelector, Stage, StructuredRequest
from paprish_pipeline.prompts import prompt


class DefenceOut(BaseModel):
    points_made: list[int] = Field(description="Numbers of the points the reader made, in any words")
    wrong: bool = Field(description="The reader said something the sentences contradict")
    reply: str


def verdict(covered: list[bool], wrong: bool) -> Literal["strong", "fair", "weak"]:
    made = sum(covered)
    if not made:
        return "weak"
    if wrong:
        return "fair" if made == len(covered) else "weak"
    return "strong" if made * 3 >= len(covered) * 2 else "fair"


async def judge(card: CardBody, text: str, selector: ModelSelector) -> Defence:
    points = "\n".join(f"{i}. {p}" for i, p in enumerate(card.points, 1))
    cited = "\n".join(f"- {s.quote}" for s in card.spans)
    provider, spec = selector.for_stage(Stage.VERIFY)
    result = await provider.structured(
        StructuredRequest(
            instructions=(
                f"{prompt('defence')}\n\nYour challenge: {card.prompt}\n\nWhat the paper says:\n{cited}\n\n"
                f"Points a good answer makes:\n{points}\n\nThe reader's answer, between the lines:\n---\n{text}\n---"
            ),
            output=DefenceOut,
        ),
        spec,
    )
    covered = [i in result.output.points_made for i in range(1, len(card.points) + 1)]
    return Defence(verdict=verdict(covered, result.output.wrong), reply=result.output.reply.strip(), covered=covered)

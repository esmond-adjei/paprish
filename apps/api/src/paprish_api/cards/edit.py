"""Changes the reader makes to a question, checked so that it can still be answered."""

import re
from typing import Any

from papergraph import CardBody, CardEdit


def edited(card: CardBody, edit: CardEdit) -> CardBody:
    """Raises ValueError, worded for the reader, when the question could no longer be answered."""
    change: dict[str, Any] = {
        k: _trimmed(v) for k, v in edit.model_dump(exclude_none=True, exclude={"archived"}).items()
    }
    if card.kind in ("link", "forgery") and change.keys() - {"prompt", "why"}:
        raise ValueError("The answers to this question can't be changed")
    if "why" in change:
        change["why"] = change["why"] or None
    if "points" in change:
        change["answer"] = " ".join(change["points"])
    new = card.model_copy(update=change)
    if new.kind in ("redacted", "term"):
        others = [a for a in new.accept if a != card.answer]
        new = new.model_copy(update={"accept": list(dict.fromkeys([new.answer, *others]))})
    _check(new)
    return new


def _trimmed(value: str | list[str]) -> str | list[str]:
    return value.strip() if isinstance(value, str) else [v.strip() for v in value if v.strip()]


def _check(card: CardBody) -> None:
    if not card.prompt:
        raise ValueError("A question needs some text")
    if card.kind == "defend" and not card.points:
        raise ValueError("Add at least one point")
    if not card.answer and not card.picture and card.kind != "versus":
        raise ValueError("A question needs an answer")
    if card.passage and len(re.findall(rf"(?<!\w){re.escape(card.answer)}(?!\w)", card.passage)) != 1:
        raise ValueError("The hidden words must be in the sentence exactly once")
    if card.choices and (
        len(card.choices) < 2 or len(set(card.choices)) < len(card.choices) or card.answer not in card.choices
    ):
        raise ValueError("Each choice must be different, with the answer among them")

"""Score questions answered from the map's own metric table, with no model."""

import re
from dataclasses import dataclass
from typing import Any

MAP_MODEL = "paprish:map"
MOST = 3

_WORD = re.compile(r"[a-z0-9]+")
_ASKS_VALUE = re.compile(
    r"^\s*(what(?:'s| is| was| were| are)?|which|how (?:much|many|fast|long|large|big|high|low|well|accurate))\b",
    re.I,
)
# Questions that want reasons or a walk-through need the model, even when they name a metric.
_WANTS_MORE = re.compile(r"\b(why|explain|how (?:does|do|did|is|was|were|are|can)|compare|versus|vs)\b", re.I)
_STOP = {
    "a", "an", "and", "are", "at", "by", "did", "do", "does", "for", "get", "got", "how", "in", "is", "it",
    "its", "much", "of", "on", "paper", "reach", "reached", "achieve", "achieved", "score", "scores", "the",
    "their", "they", "this", "to", "value", "was", "were", "what", "which", "with", "model", "result",
    "results", "number", "s",
}  # fmt: skip


# Extraction sometimes writes these in place of a value or a dataset.
_UNSTATED = re.compile(r"\bnot (?:quantified|specified|stated|given|reported)\b|same as above", re.I)
_GENERIC = {"score", "scores", "result", "results", "performance", "number", "numbers"}


def _words(text: str | None) -> set[str]:
    return {w for w in _WORD.findall((text or "").lower()) if w not in _STOP}


@dataclass
class _Hit:
    score: int
    importance: float
    metric: dict[str, Any]
    sentence: str | None
    checked: bool


def _num(v: float) -> str:
    return f"{v:g}" if abs(v) < 1e6 else f"{v:,.0f}"


def _line(m: dict[str, Any], sentence: str | None) -> str:
    name, unit = str(m["name"]), m.get("unit")
    value = _num(float(m["value"]))
    if unit and unit.lower() not in name.lower():
        value = f"{value} {unit}"
    out = f"{name}: {value}"
    if m.get("dataset") and not _UNSTATED.search(str(m["dataset"])):
        out += f" on {m['dataset']}"
    if m.get("baseline_value"):
        against = f"{_num(float(m['baseline_value']))}"
        out += f", against {against}" + (f" for {m['baseline_name']}" if m.get("baseline_name") else "")
    elif m.get("baseline_name"):
        out += f", compared with {m['baseline_name']}"
    return out + (f" [{sentence}]" if sentence else "")


def answer_from_map(question: str, graph: dict[str, Any] | None) -> str | None:
    """The map's matching numbers as a short answer, or None when the question needs the model."""
    if not graph or not _ASKS_VALUE.search(question) or _WANTS_MORE.search(question):
        return None
    # A short name before the title's colon, such as "Ekya", says which paper, not which number.
    title = str((graph.get("paper") or {}).get("title") or "")
    asked = _words(question) - (_words(title.split(":")[0]) if ":" in title else set())
    generic = bool(set(_WORD.findall(question.lower())) & _GENERIC)
    hits: list[_Hit] = []
    for node in graph.get("nodes", []):
        checked = node.get("verification") or {}
        if checked.get("status") == "failed":
            continue
        sure = checked.get("numbers_checked") is not False
        fallback = next((sid for sp in node.get("spans") or [] for sid in sp.get("sentence_ids") or []), None)
        for m in node.get("metrics") or []:
            # Models write 0 where the paper gives no number.
            if not m.get("value") or not m.get("name"):
                continue
            if _UNSTATED.search(f"{m['name']} {m.get('unit') or ''}"):
                continue
            dataset = _words(m.get("dataset"))
            named = asked & (_words(m["name"]) | _words(m.get("unit"))) - dataset
            where = asked & dataset
            if not named and not (generic and where):
                continue
            span = m.get("span") or {}
            sentence = next(iter(span.get("sentence_ids") or []), None) or fallback
            hits.append(_Hit(2 * len(named) + len(where), float(node.get("importance") or 0), m, sentence, sure))
    if not hits:
        return None
    best = max(h.score for h in hits)
    # Leaving out a number the check could not find would hide that there is another answer.
    if not all(h.checked for h in hits if h.score == best):
        return None
    top: dict[tuple[float, str], _Hit] = {}
    for h in sorted((h for h in hits if h.score == best), key=lambda h: -h.importance):
        key = (float(h.metric["value"]), str(h.metric.get("unit") or "").lower())
        top.setdefault(key, h)
    # More matches than that means the question is too loose to pick from; the model can ask back.
    if len(top) > MOST:
        return None
    lines = [_line(h.metric, h.sentence) for h in top.values()]
    if len(lines) == 1:
        return f"{lines[0]}.\n\nTaken from the map's numbers, without asking a model."
    body = "\n".join(f"- {line}" for line in lines)
    return f"The map holds these numbers:\n\n{body}\n\nTaken from the map's numbers, without asking a model."

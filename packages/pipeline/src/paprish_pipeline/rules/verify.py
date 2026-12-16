"""Checks a map point against the text it quotes, settling the clear cases so a judge sees only the rest."""

import re
from collections.abc import Callable
from dataclasses import dataclass

from paprish_pipeline.extract.build import number_found, numbers_in
from paprish_pipeline.rules.text import Idf, content

type Entail = Callable[[list[tuple[str, str]]], list[tuple[float, float]]]
"""(premise, hypothesis) pairs to (chance it follows, chance it contradicts)."""

VERIFIED_SCORE = 0.9
ENTAILED = 0.7
CONTRADICTED = 0.3
NUMBERS_MISSING_SCORE = 0.55
LABEL_COVERED = 0.75
ALL_COVERED = 0.6

NEGATION = re.compile(
    r"\b(?:not|no|never|none|neither|nor|without|cannot|can't|doesn't|don't|isn't|aren't|fails?|unable)\b", re.I
)
MORE = re.compile(
    r"\b(?:more|higher|faster|better|larger|increase[sd]?|outperform\w*|improv\w*|exceed\w*|beats?)\b", re.I
)
LESS = re.compile(r"\b(?:less|lower|slower|worse|smaller|decrease[sd]?|underperform\w*|degrad\w*|fall short)\b", re.I)
STRONG = re.compile(
    r"\b(?:always|never|all|every|guarantee[sd]?|prove[sn]?|proof|optimal|best|state[- ]of[- ]the[- ]art|first)\b", re.I
)
WORD_NUMBERS = {
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
    "eleven": 11, "twelve": 12, "twenty": 20, "hundred": 100, "thousand": 1000, "million": 1e6, "billion": 1e9,
    "twice": 2, "double": 2, "half": 0.5, "thrice": 3, "triple": 3,
}  # fmt: skip
# Counting words in a claim are mostly prose ("three properties"); only these say a quantity.
TIMES = {"twice": 2, "double": 2, "doubles": 2, "half": 0.5, "halves": 0.5, "triple": 3, "thrice": 3}
_NAMED_NUMBER = re.compile(
    r"\b(?:[A-Za-z]+-?\d+[A-Za-z0-9]*|(?:Theorem|Lemma|Corollary|Proposition|Definition|Section|Sect?\.|Table|Figure|"
    r"Fig\.|Eq\.|Equation|Appendix|Algorithm|Step|Condition|Case|Claim|Example|Remark|s)\s*\(?[\d.]+\)?)",
    re.I,
)


@dataclass(frozen=True)
class Check:
    """`score` is None when the rules cannot settle the point and a judge should."""

    score: float | None
    note: str
    label_cover: float
    cover: float
    flagged: bool = False


def _numbers(text: str) -> set[float]:
    found = numbers_in(_NAMED_NUMBER.sub(" ", text))
    found |= {v for w, v in WORD_NUMBERS.items() if re.search(rf"\b{w}\b", text, re.I)}
    return found


def _times(text: str) -> set[float]:
    return {v for w, v in TIMES.items() if re.search(rf"\b{w}\b", text, re.I)}


def quoted_numbers(text: str) -> set[float]:
    return numbers_in(text, words=True) | _numbers(text) | _times(text)


def claimed_numbers(label: str, summary: str) -> set[float]:
    """Numbers a point states, leaving out names like "Table 2" and the counts 0 and 1 that prose is full of."""
    claimed = {n for n in numbers_in(_NAMED_NUMBER.sub(" ", f"{label}. {summary}")) if n not in (0, 1)}
    return claimed | _times(label)


def _cover(claim: str, quoted: set[str], idf: Idf) -> float:
    stems = set(content(claim))
    if not stems:
        return 1.0
    total = sum(idf(w) for w in stems)
    return sum(idf(w) for w in stems if w in quoted) / total if total else 1.0


def check(label: str, summary: str, quote: str, idf: Idf) -> Check:
    claim = f"{label}. {summary}".strip()
    quoted = set(content(quote))
    label_cover, cover = _cover(label, quoted, idf), _cover(claim, quoted, idf)

    pool = quoted_numbers(quote)
    missing = sorted({f"{n:g}" for n in claimed_numbers(label, summary) if not number_found(n, pool)})
    if missing:
        return Check(NUMBERS_MISSING_SCORE, f"Not in the cited text: {', '.join(missing)}", label_cover, cover)

    def flips(pattern: re.Pattern[str]) -> bool:
        return bool(pattern.search(label)) and not pattern.search(quote)

    turned = (MORE.search(label) and LESS.search(quote) and not MORE.search(quote)) or (
        LESS.search(label) and MORE.search(quote) and not LESS.search(quote)
    )
    if flips(NEGATION) or flips(STRONG) or turned:
        return Check(None, "", label_cover, cover, flagged=True)
    # Shared words prove little when the point turns on a direction, a negation or a strong word.
    pointed = any(p.search(label) for p in (NEGATION, MORE, LESS, STRONG))
    if not pointed and label_cover >= LABEL_COVERED and cover >= ALL_COVERED:
        return Check(VERIFIED_SCORE, "", label_cover, cover)
    return Check(None, "", label_cover, cover)

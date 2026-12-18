"""Splits running text into sentences, knowing the abbreviations and citation marks papers use."""

# ruff: noqa: RUF001

import re

_ABBREVIATIONS = set(
    [
        "fig",
        "figs",
        "eq",
        "eqs",
        "eqn",
        "eqns",
        "sec",
        "secs",
        "ref",
        "refs",
        "tab",
        "ch",
        "chap",
        "no",
        "nos",
        "vol",
        "vols",
        "pp",
        "p",
        "al",
        "e.g",
        "i.e",
        "cf",
        "vs",
        "resp",
        "approx",
        "ca",
        "dr",
        "mr",
        "mrs",
        "ms",
        "prof",
        "st",
        "jr",
        "sr",
        "inc",
        "ltd",
        "corp",
        "co",
        "dept",
        "univ",
        "ed",
        "eds",
        "et",
        "viz",
        "w.r.t",
        "a.k.a",
        "i.i.d",
        "u.s",
        "u.k",
        "alg",
        "thm",
        "prop",
        "def",
        "lem",
        "cor",
        "app",
        "appx",
        "suppl",
        "supp",
        "est",
        "min",
        "max",
        "avg",
        "std",
        "var",
        "dim",
    ]
)
_OPENERS = set(
    [
        "The",
        "This",
        "These",
        "Those",
        "That",
        "A",
        "An",
        "We",
        "It",
        "In",
        "For",
        "If",
        "As",
        "At",
        "On",
        "To",
        "By",
        "Our",
        "Their",
        "They",
        "There",
        "Then",
        "Thus",
        "When",
        "While",
        "Where",
        "Here",
        "Hence",
        "However",
        "Let",
        "With",
        "From",
        "Since",
        "Such",
        "Each",
        "Both",
        "Note",
        "Given",
        "Finally",
        "Moreover",
        "Furthermore",
        "Therefore",
    ]
)
# An end mark, any closing quote or bracket, any citation glued to it, then a space and something that opens a sentence.
_END = re.compile(
    r"[.!?…][\"'”’)\]]*(?:(?<=[a-z)][.!?…])(?:\d{1,3}(?:[,–-]\d{1,3})*)|\s?\[\d[\d,\s–-]*\])?"
    r"\s+(?=[\"'“‘(\[]*[A-Z0-9Α-ΩÀ-Þ•])"
)


def spans(text: str) -> list[tuple[int, int]]:
    """Start and end of each sentence."""
    out, start = [], 0
    for m in _END.finditer(text):
        if _goes_on(text, m):
            continue
        out.append((start, start + len(text[start : m.end()].rstrip())))
        start = m.end()
    if text[start:].strip():
        out.append((start, start + len(text[start:].rstrip())))
    return out


def _goes_on(text: str, m: re.Match[str]) -> bool:
    if text[m.start()] != ".":
        return False
    before = re.split(r"[\s(\[“\"]", text[: m.start()])[-1]
    after = text[m.end() :].lstrip("\"'“‘([")
    if before.lower() in {"al", "etc"}:
        # "et al. The" ends a sentence, "et al. 2019" does not.
        return before.lower() == "al" and after[:1].isdigit()
    if before.lower() in _ABBREVIATIONS:
        return True
    if re.fullmatch(r"(?:[A-Z]\.)*[A-Z]", before):
        # An initial, as in "J. Smith", unless a symbol ends the sentence, as in "of size N. The".
        return after.split(maxsplit=1)[0] not in _OPENERS if after else False
    # A list number, as in "1. First".
    return before.isdigit() and not text[: m.start() - len(before)].strip()

"""Reads printed references, and finds where the text cites them."""

# ruff: noqa: RUF001

import re
from collections.abc import Iterator
from dataclasses import dataclass

from papergraph import BibEntry

_NAME = r"(?:(?:van|von|de|der|den|del|della|di|da|dos|la|le|el|al|bin|ten|ter)\s+)*[A-ZÀ-Ž][\wÀ-ɏ'’-]+"
_INITIALS = r"(?:[A-Z\u00c0-\u017d]\.[\s-]*)+"
# "[Barto et al., 1995] Andrew G. Barto ..."
_NAMED = re.compile(r"^\s*\[([^\]]{3,80}?,?\s*(?:19|20)\d{2}[a-z]?)\]\s*")
# "Zheng, K., Han, J. M. & Polu, S. Title" or "Choppara P, Mangalampalli S. Title".
_LISTED = re.compile(
    rf"^(?:(?:{_NAME}(?:[\s-]{_NAME})?,\s*{_INITIALS}(?:,\s*|&\s*|and\s+|\s)*)+(?:et\s+al\.\s*)?"
    rf"|(?:{_NAME}(?:[\s-]{_NAME})?\s+[A-Z]{{1,3}}(?:,\s*|\.\s+))+(?:et\s+al\.\s*)?)(?=[A-Z\d])"
)
_LABEL = re.compile(r"^\s*(?:\[(\d{1,3}|[A-Za-z][\w+*-]{1,12})\]|(\d{1,3})\.(?=\s|[A-Z])|(\d{1,3})(?=\s+[A-Z]))\s*")
_YEAR = re.compile(r"(?<![\d.:/-])((?:19|20)\d{2})(?![\d/-])")
_DOI = re.compile(r"\b(10\.\d{4,9}/[^\s,;\"”]+)", re.IGNORECASE)
_ARXIV = re.compile(
    r"(?:arXiv[:\s]*(?:preprint\s*)?(?:arXiv[:\s]*)?|abs/|arxiv\.org/(?:abs|pdf)/)(\d{4}\.\d{4,5})", re.I
)
_QUOTED = re.compile(r"[“\"](.{8,}?)[,.]?[”\"]")
_NOT_TITLE = re.compile(
    r"^(?:in\b|arxiv|corr\b|proc\b|https?:|doi\b|\d|vol\b|pp?\b|ieee\b|acm\b|journal\b|url\b)", re.I
)


def label_of(raw: str) -> str | None:
    m = _NAMED.match(raw) or _LABEL.match(raw)
    return next((g for g in m.groups() if g), None) if m else None


def read(raw: str, number: int) -> BibEntry:
    label = label_of(raw)
    body = _LABEL.sub("", _NAMED.sub("", raw)) if label else raw
    years = [int(y) for y in _YEAR.findall(_ARXIV.sub(" ", body))]
    arxiv, doi = _ARXIV.search(raw), _DOI.search(raw)
    title, names = _title(body)
    return BibEntry(
        id=f"b{number}",
        label=f"[{label}]" if label else None,
        title=title,
        authors=authors(names),
        year=_year(body, years),
        doi=doi.group(1).rstrip(".)") if doi else None,
        arxiv_id=arxiv.group(1) if arxiv else None,
        raw=raw,
    )


def _year(body: str, years: list[int]) -> int | None:
    m = re.search(r"\(((?:19|20)\d{2})[a-z]?\)", body)
    return int(m.group(1)) if m else (years[-1] if years else None)


def _title(body: str) -> tuple[str | None, str]:
    """The title, and the text before it that names the authors."""
    if m := _QUOTED.search(body):
        return m.group(1).strip(" ,."), body[: m.start()]
    # "Smith, J., & Doe, A. (2019). Title. Venue", with the year between authors and title.
    if (m := re.search(r"[,.]?\s*\(?((?:19|20)\d{2})[a-z]?\)?[.,:]\s+", body)) and 4 < m.start() < 0.6 * len(body):
        title = _parts(body[m.end() :])
        if title and not _NOT_TITLE.match(title[0]):
            return title[0], body[: m.start()]
    if m := _LISTED.match(body):
        title = _parts(body[m.end() :])
        if title and len(title[0]) > 8:
            return title[0], body[: m.end()]
    parts = _parts(body)
    for i, part in enumerate(parts[1:], 1):
        if len(part) > 8 and not _NOT_TITLE.match(part):
            return part, ". ".join(parts[:i])
    if len(parts) > 1:
        return parts[0], ""
    return None, body


def _parts(text: str) -> list[str]:
    """The text cut at full stops, but not after initials, "et al." or short forms."""
    out, start = [], 0
    for m in re.finditer(r"[.?!]\s+", text):
        before = re.split(r"[\s,]", text[start : m.start()])[-1]
        if text[m.start()] == "." and (
            (re.fullmatch(r"(?:[A-Z]\.?-|[A-Z]\.)*[A-Z]", before)) or before in {"Jr", "vs"}
        ):
            continue
        if before == "al" and m.end() < len(text) and not text[m.end()].isupper():
            continue
        part = text[start : m.start() + (text[m.start()] != ".")].strip(" ,;")
        if part:
            out.append(part)
        start = m.end()
    tail = text[start:].strip(" ,;.")
    return [*out, tail] if tail else out


def authors(text: str) -> list[str]:
    text = re.sub(r"\(?\b(?:19|20)\d{2}[a-z]?\)?|\bet al\b\.?|\(?\beds?\b\.?\)?", " ", text).strip(" ,.;")
    if not text or len(text) > 2500:
        return []
    forward = re.match(rf"{_INITIALS}{_NAME}", text)
    reversed_names = [] if forward else re.findall(rf"({_NAME}(?:[\s-]{_NAME})?),\s*({_INITIALS})", text + ".")
    if reversed_names and len(reversed_names) >= max(1, text.count(",") / 3):
        return [f"{first.strip()} {last}" for last, first in reversed_names]
    if plain := re.findall(rf"({_NAME}(?:\s{_NAME})?)\s+([A-Z]{{1,3}})(?=,|;|$|\s+and\b)", text):
        return [f"{first} {last}" for last, first in plain]
    names = [n.strip(" .") for n in re.split(r",\s*(?:and\s+|&\s*)?|\s+and\s+|\s*&\s*|;\s*", text)]
    return [n for n in names if 2 < len(n) < 60 and n[0].isalpha() and n != "others"]


@dataclass
class Mark:
    start: int
    end: int
    bib_id: str | None


class Finder:
    """Finds citation marks in a sentence: "[3, 5-7]", "(Smith et al., 2019)", "Smith (2019)" or raised numbers."""

    def __init__(self, entries: list[BibEntry]) -> None:
        self.by_label = {e.label.strip("[]"): e.id for e in entries if e.label}
        self.numbered = sum(k.isdigit() for k in self.by_label) > 0.5 * max(1, len(entries))
        self.entries = entries
        self.by_name: dict[tuple[str, int], list[BibEntry]] = {}
        for e in entries:
            # The first word group of the raw text is the surname or holds it, whichever way names are written.
            printed = re.split(r",|\s+(?:and|et)\s", (e.label or e.raw or "").strip("[]"))[0]
            for surname in {_surname(a) for a in e.authors[:1]} | {_surname(printed)}:
                if surname and e.year:
                    self.by_name.setdefault((surname, e.year), []).append(e)

    def brackets(self, text: str) -> Iterator[Mark]:
        for m in re.finditer(r"\[([^\[\]]{1,80})\]", text):
            at = m.start(1)
            pieces = list(re.finditer(r"[^,;]+", m.group(1)))
            if not all(re.fullmatch(r"\s*[\w+*-]+(?:\s*[-–—]\s*\d+)?\s*", p.group()) for p in pieces):
                continue
            # An interval such as "[0, 1]" names a number no reference has.
            if any(n not in self.by_label for n in re.findall(r"(?<![\w+*-])\d+(?![\w+*])", m.group(1))):
                continue
            for p in pieces:
                label = p.group().strip()
                if span := re.fullmatch(r"(\d+)\s*[-–—]\s*(\d+)", label):
                    first, last = int(span.group(1)), int(span.group(2))
                    if last - first < 60:
                        for n in range(first, last + 1):
                            if str(n) in self.by_label:
                                yield Mark(at + p.start(), at + p.end(), self.by_label[str(n)])
                elif label in self.by_label:
                    yield Mark(at + p.start(), at + p.end(), self.by_label[label])
        # "[3]-[6]" cites the ones between as well.
        for m in re.finditer(r"\[(\d+)\]\s*[-–—]\s*\[(\d+)\]", text):
            for n in range(int(m.group(1)) + 1, min(int(m.group(2)), int(m.group(1)) + 60)):
                if str(n) in self.by_label:
                    yield Mark(m.start(), m.end(), self.by_label[str(n)])

    def raised(self, text: str, small: list[bool]) -> Iterator[Mark]:
        """Numbers printed small and high, where `small` says which characters are."""
        for m in re.finditer(r"\d[\d,–-]*", text):
            if not all(small[m.start() : m.end()]):
                continue
            for p in re.finditer(r"(\d+)(?:[–-](\d+))?", m.group()):
                first, last = int(p.group(1)), int(p.group(2) or p.group(1))
                for n in range(first, min(last, first + 60) + 1):
                    if str(n) in self.by_label:
                        yield Mark(m.start() + p.start(), m.start() + p.end(), self.by_label[str(n)])

    def names(self, text: str) -> Iterator[Mark]:
        who = rf"({_NAME})(?:\s+et\s+al\.?|(?:,\s*{_NAME})*,?\s+(?:and|&)\s+{_NAME})?(?:['’]s)?"
        for m in re.finditer(
            rf"{who}\s*[,(\[]?\s*((?:19|20)\d{{2}})([a-z])?((?:\s*[,;]\s*(?:19|20)\d{{2}}[a-z]?)*)", text
        ):
            years = [(m.group(2), m.group(3)), *re.findall(r"((?:19|20)\d{2})([a-z])?", m.group(4))]
            for year, letter in years:
                found = self.by_name.get((_surname(m.group(1)), int(year)), [])
                if letter and len(found) > 1:
                    found = [e for e in found if f"{year}{letter}" in (e.raw or "")] or found
                if found:
                    yield Mark(m.start(), m.end(), found[0].id)


def _surname(name: str) -> str:
    name = re.sub(r"^\s*\[.*?\]\s*|\(.*", "", name).strip(" .,")
    words = [w for w in re.split(r"\s+", name) if not re.fullmatch(r"(?:[A-Z]\.?-?)+", w)]
    return words[-1].lower() if words else ""

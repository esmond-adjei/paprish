"""Finds quoted text again in another copy of a paper, whose pages may be laid out differently."""

import unicodedata
from collections.abc import Callable, Iterable
from dataclasses import dataclass

import pypdfium2 as pdfium

from papergraph import BBox
from paprish_pipeline.parse.pdf import line_boxes, open_pdf, page_text

# A shorter quote could match anywhere, so it is only looked for on its own page.
_DISTINCT = 12


@dataclass(frozen=True)
class Quote:
    text: str
    page: int


def _letters(text: str, indexes: Iterable[int]) -> tuple[str, list[int]]:
    """Letters and digits only, with each one's index: copies differ in spaces, hyphens and ligatures."""
    kept: list[str] = []
    places: list[int] = []
    for char, i in zip(text, indexes, strict=True):
        for c in unicodedata.normalize("NFKD", char).lower():
            if c.isalnum():
                kept.append(c)
                places.append(i)
    return "".join(kept), places


def find_quotes(data: bytes, quotes: list[Quote]) -> list[list[BBox] | None]:
    """Each quote's boxes on the page nearest the one it was on, or None when it is not in this PDF."""
    with open_pdf(data) as pdf:
        pages: dict[int, tuple[str, list[int]]] = {}

        def letters(n: int) -> tuple[str, list[int]]:
            if n not in pages:
                textpage = pdf[n - 1].get_textpage()
                pages[n] = _letters(*page_text(textpage))
                textpage.close()
            return pages[n]

        return [_find(pdf, q, letters) for q in quotes]


def _find(pdf: pdfium.PdfDocument, quote: Quote, letters: Callable[[int], tuple[str, list[int]]]) -> list[BBox] | None:
    wanted, _ = _letters(quote.text, range(len(quote.text)))
    if not wanted:
        return None
    order = sorted(range(1, len(pdf) + 1), key=lambda n: abs(n - quote.page))
    for n in order if len(wanted) >= _DISTINCT else [p for p in order if p == quote.page]:
        text, places = letters(n)
        at = text.find(wanted)
        if at < 0:
            continue
        page = pdf[n - 1]
        textpage = page.get_textpage()
        boxes = line_boxes(page, textpage, range(places[at], places[at + len(wanted) - 1] + 1), n)
        textpage.close()
        if boxes:
            return boxes
    return None

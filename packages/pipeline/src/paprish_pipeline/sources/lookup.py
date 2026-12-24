"""Quick details for a dropped PDF, before the full read: an arXiv id or DOI from its first page, looked up online."""

import asyncio
import html
import re
import unicodedata
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import quote

import httpx2

from paprish_pipeline.parse.pdf import PdfError, open_pdf
from paprish_pipeline.sources.arxiv import USER_AGENT, ArxivError, fetch_meta

_ARXIV = re.compile(r"arXiv:\s*(?P<id>\d{4}\.\d{4,5}|[a-z][a-z\-]+(?:\.[A-Z]{2})?/\d{7})(?P<v>v\d+)?", re.IGNORECASE)
# The stamp arXiv prints down the first page names the paper itself; any other id there may be a cited work's.
_STAMP = re.compile(_ARXIV.pattern + r"\s*\[[a-z-]+(?:\.[a-z-]+)?\]", re.IGNORECASE)
_DOI = re.compile(r"\b(?:doi:\s*|doi\.org/)?(10\.\d{4,9}/[^\s\"<>]+)", re.IGNORECASE)
_TAG = re.compile(r"<[^>]+>")


class DetailsLookupError(ValueError):
    pass


@dataclass
class Found:
    title: str
    authors: list[str] = field(default_factory=list)
    year: int | None = None
    venue: str | None = None
    abstract: str | None = None
    arxiv_id: str | None = None
    doi: str | None = None


def first_page_text(data: bytes) -> str:
    try:
        with open_pdf(data) as pdf:
            return pdf[0].get_textpage().get_text_range() if len(pdf) else ""
    except PdfError:
        return ""


def _stamp(text: str) -> re.Match[str] | None:
    return next((m for m in _STAMP.finditer(text) if m["v"]), None)


def _names(text: str, title: str) -> bool:
    """Whether the title is in the text, compared by letters alone, as pages break and hyphenate it."""

    def letters(s: str) -> str:
        return "".join(c for c in unicodedata.normalize("NFKD", s).lower() if c.isalpha())

    wanted = letters(html.unescape(_TAG.sub("", title)))
    return bool(wanted) and wanted in letters(text)


def find_ids(text: str) -> tuple[str | None, str | None]:
    """The arXiv id (with its version) and the DOI printed on a page, if any."""
    arxiv = _stamp(text) or _ARXIV.search(text)
    doi = _DOI.search(text)
    return (
        arxiv.group("id") + (arxiv.group("v") or "") if arxiv else None,
        doi.group(1).rstrip(".,;:)]}") if doi else None,
    )


def _plain(text: str | None) -> str | None:
    if not text:
        return None
    words = re.sub(r"\s+([.,;:])", r"\1", " ".join(_TAG.sub(" ", text).split()))
    return re.sub(r"^abstract[\s.:]*", "", words, flags=re.IGNORECASE) or None


def parse_crossref(payload: dict[str, Any], doi: str) -> Found:
    work = payload.get("message") or {}
    title = " ".join(" ".join(work.get("title") or []).split())
    if not title:
        raise DetailsLookupError(f"Crossref has no title for {doi}")
    authors = [
        " ".join(p for p in (a.get("given"), a.get("family")) if p) or a.get("name", "")
        for a in work.get("author") or []
    ]
    year = None
    for key in ("issued", "published", "published-print", "published-online"):
        parts = (work.get(key) or {}).get("date-parts") or [[None]]
        if parts and parts[0] and isinstance(parts[0][0], int):
            year = parts[0][0]
            break
    venue = next(iter(work.get("container-title") or []), None)
    return Found(
        title=title,
        authors=[a for a in authors if a],
        year=year,
        venue=venue,
        abstract=_plain(work.get("abstract")),
        doi=doi,
    )


async def fetch_crossref(doi: str, client: httpx2.AsyncClient | None = None) -> Found:
    c = client or httpx2.AsyncClient(headers={"User-Agent": USER_AGENT}, follow_redirects=True, timeout=20)
    try:
        r = await c.get(f"https://api.crossref.org/works/{quote(doi, safe='/')}")
        r.raise_for_status()
        return parse_crossref(r.json(), doi)
    except (httpx2.HTTPError, ValueError) as exc:
        raise DetailsLookupError(f"could not get details for {doi} from Crossref: {exc}") from exc
    finally:
        if client is None:
            await c.aclose()


async def lookup(data: bytes, client: httpx2.AsyncClient | None = None) -> Found | None:
    """None when the first page names neither an arXiv id nor a DOI, or only those of other papers."""
    text = await asyncio.to_thread(first_page_text, data)
    arxiv_id, doi = find_ids(text)
    if arxiv_id:
        try:
            meta = await fetch_meta(arxiv_id, client)
        except ArxivError as exc:
            raise DetailsLookupError(str(exc)) from exc
        if _stamp(text) or _names(text, meta.title):
            return Found(
                title=meta.title,
                authors=meta.authors,
                year=meta.year,
                venue=meta.venue,
                abstract=meta.summary,
                arxiv_id=arxiv_id,
                doi=doi,
            )
    if doi:
        found = await fetch_crossref(doi, client)
        return found if _names(text, found.title) else None
    return None

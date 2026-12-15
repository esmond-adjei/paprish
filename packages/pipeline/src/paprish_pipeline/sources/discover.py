"""Finds papers outside the library: arXiv for recent preprints, OpenAlex for published work and citation counts."""

import asyncio
import re
from dataclasses import dataclass, field
from typing import Any

import httpx2
from lxml import etree

from paprish_pipeline.sources.arxiv import _ATOM, USER_AGENT, parse_arxiv_id

ARXIV = "https://export.arxiv.org/api/query"
OPENALEX = "https://api.openalex.org/works"
ABSTRACT = 600
_WORD = re.compile(r"[\w-]+", re.UNICODE)
_ARXIV_DOI = re.compile(r"10\.48550/arxiv\.(?P<id>.+)$", re.IGNORECASE)


@dataclass
class Found:
    title: str
    authors: list[str] = field(default_factory=list)
    year: int | None = None
    abstract: str | None = None
    arxiv_id: str | None = None
    doi: str | None = None
    url: str | None = None
    cited_by: int | None = None
    source: str = ""


class DiscoverError(RuntimeError):
    pass


def _short(text: str | None) -> str | None:
    text = " ".join((text or "").split())
    if len(text) <= ABSTRACT:
        return text or None
    return text[:ABSTRACT].rsplit(" ", 1)[0] + "…"


def arxiv_query(words: str) -> str:
    """Every word must appear somewhere in the record, as arXiv's own search box does."""
    terms = _WORD.findall(words)
    return " AND ".join(f"all:{t}" for t in terms) if terms else "all:*"


def parse_arxiv_feed(xml: bytes) -> list[Found]:
    try:
        root = etree.fromstring(xml)
    except etree.XMLSyntaxError as exc:
        raise DiscoverError("arXiv returned an unreadable answer") from exc
    found = []
    for entry in root.findall("a:entry", _ATOM):
        title = " ".join(entry.findtext("a:title", default="", namespaces=_ATOM).split())
        link = entry.findtext("a:id", default="", namespaces=_ATOM)
        try:
            arxiv_id = re.sub(r"v\d+$", "", parse_arxiv_id(link))
        except ValueError:
            continue
        published = entry.findtext("a:published", default="", namespaces=_ATOM)
        found.append(
            Found(
                title=title,
                authors=[
                    " ".join(a.findtext("a:name", default="", namespaces=_ATOM).split())
                    for a in entry.findall("a:author", _ATOM)
                ],
                year=int(published[:4]) if published[:4].isdigit() else None,
                abstract=_short(entry.findtext("a:summary", default="", namespaces=_ATOM)),
                arxiv_id=arxiv_id,
                url=f"https://arxiv.org/abs/{arxiv_id}",
                source="arXiv",
            )
        )
    return [f for f in found if f.title]


def _abstract(inverted: dict[str, list[int]] | None) -> str | None:
    """OpenAlex stores an abstract as word -> positions."""
    if not inverted:
        return None
    at = {i: w for w, places in inverted.items() for i in places}
    return _short(" ".join(at[i] for i in sorted(at)))


def _arxiv_of(work: dict[str, Any]) -> str | None:
    if m := _ARXIV_DOI.search(work.get("doi") or ""):
        return m.group("id")
    for loc in work.get("locations") or []:
        url = (loc or {}).get("landing_page_url") or ""
        if "arxiv.org" in url:
            try:
                return re.sub(r"v\d+$", "", parse_arxiv_id(url))
            except ValueError:
                continue
    return None


def parse_openalex(data: dict[str, Any]) -> list[Found]:
    found = []
    for work in data.get("results") or []:
        title = " ".join((work.get("title") or "").split())
        if not title:
            continue
        doi = (work.get("doi") or "").removeprefix("https://doi.org/") or None
        arxiv_id = _arxiv_of(work)
        landing = ((work.get("primary_location") or {}).get("landing_page_url")) or None
        found.append(
            Found(
                title=title,
                authors=[
                    name
                    for a in work.get("authorships") or []
                    if (name := ((a or {}).get("author") or {}).get("display_name"))
                ],
                year=work.get("publication_year"),
                abstract=_abstract(work.get("abstract_inverted_index")),
                arxiv_id=arxiv_id,
                doi=None if arxiv_id and doi and doi.lower().startswith("10.48550/") else doi,
                url=f"https://arxiv.org/abs/{arxiv_id}" if arxiv_id else landing or (doi and f"https://doi.org/{doi}"),
                cited_by=work.get("cited_by_count"),
                source="OpenAlex",
            )
        )
    return found


def _key(title: str) -> str:
    return " ".join(_WORD.findall(title.lower()))


def merged(*lists: list[Found], limit: int) -> list[Found]:
    """Takes from each list in turn, skipping a paper already taken; an OpenAlex record lends a match its citations."""
    out: list[Found] = []
    by_arxiv: dict[str, Found] = {}
    by_title: dict[str, Found] = {}
    for rank in range(max((len(x) for x in lists), default=0)):
        for found in lists:
            if rank >= len(found):
                continue
            f = found[rank]
            same = (f.arxiv_id and by_arxiv.get(f.arxiv_id)) or by_title.get(_key(f.title))
            if same:
                same.cited_by = same.cited_by if same.cited_by is not None else f.cited_by
                same.doi = same.doi or f.doi
                continue
            out.append(f)
            if f.arxiv_id:
                by_arxiv[f.arxiv_id] = f
            by_title[_key(f.title)] = f
    return out[:limit]


async def search_arxiv(words: str, limit: int, client: httpx2.AsyncClient) -> list[Found]:
    r = await client.get(
        ARXIV, params={"search_query": arxiv_query(words), "max_results": limit, "sortBy": "relevance"}
    )
    r.raise_for_status()
    return parse_arxiv_feed(r.content)


async def search_openalex(words: str, limit: int, client: httpx2.AsyncClient) -> list[Found]:
    r = await client.get(
        OPENALEX,
        params={
            "search": words,
            "per_page": limit,
            "select": "id,doi,title,publication_year,authorships,abstract_inverted_index,cited_by_count,"
            "locations,primary_location",
        },
    )
    r.raise_for_status()
    return parse_openalex(r.json())


async def find(words: str, limit: int = 8, client: httpx2.AsyncClient | None = None) -> list[Found]:
    """Both sources at once; one failing still gives the other's papers."""
    c = client or httpx2.AsyncClient(headers={"User-Agent": USER_AGENT}, follow_redirects=True, timeout=30)
    try:
        results = await asyncio.gather(
            search_openalex(words, limit, c), search_arxiv(words, limit, c), return_exceptions=True
        )
    finally:
        if client is None:
            await c.aclose()
    lists = [r for r in results if isinstance(r, list)]
    if not lists:
        raise DiscoverError(f"could not reach OpenAlex or arXiv: {results[0]}")
    return merged(*lists, limit=limit)

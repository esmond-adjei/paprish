"""arXiv ids from whatever the user pastes, plus metadata and PDF download."""

import re
from dataclasses import dataclass, field

import httpx2
from lxml import etree

_NEW = r"\d{4}\.\d{4,5}"
_OLD = r"[a-z][a-z\-]+(?:\.[A-Z]{2})?/\d{7}"
_ID = re.compile(rf"(?P<id>{_NEW}|{_OLD})(?P<v>v\d+)?", re.IGNORECASE)
_URL = re.compile(rf"arxiv\.org/(?:abs|pdf|html|format)/(?P<id>{_NEW}|{_OLD})(?P<v>v\d+)?", re.IGNORECASE)
_ATOM = {"a": "http://www.w3.org/2005/Atom", "arxiv": "http://arxiv.org/schemas/atom"}
USER_AGENT = "paprish/0.1 (local research reader)"


class ArxivError(ValueError):
    pass


def parse_arxiv_id(text: str) -> str:
    """Accepts '1706.03762', 'arXiv:1706.03762v7', or any arxiv.org abs, pdf or html link; keeps the version."""
    value = text.strip()
    m = _URL.search(value) or _ID.fullmatch(value.removeprefix("arXiv:").removeprefix("arxiv:").strip())
    if not m:
        raise ArxivError(f"not an arXiv id or link: {text!r}")
    return m.group("id") + (m.group("v") or "")


@dataclass
class ArxivMeta:
    arxiv_id: str
    title: str
    authors: list[str] = field(default_factory=list)
    year: int | None = None
    summary: str | None = None
    venue: str | None = None


def parse_atom(xml: bytes, arxiv_id: str) -> ArxivMeta:
    try:
        root = etree.fromstring(xml)
    except etree.XMLSyntaxError as exc:
        raise ArxivError("arXiv returned an unreadable answer") from exc
    entry = root.find("a:entry", _ATOM)
    title = entry.findtext("a:title", default="", namespaces=_ATOM) if entry is not None else ""
    if entry is None or not title.strip() or entry.find("a:id", _ATOM) is None:
        raise ArxivError(f"arXiv has no paper {arxiv_id}")
    published = entry.findtext("a:published", default="", namespaces=_ATOM)
    journal = entry.findtext("arxiv:journal_ref", default="", namespaces=_ATOM)
    return ArxivMeta(
        arxiv_id=arxiv_id,
        title=" ".join(title.split()),
        authors=[
            " ".join((a.findtext("a:name", default="", namespaces=_ATOM)).split())
            for a in entry.findall("a:author", _ATOM)
        ],
        year=int(published[:4]) if published[:4].isdigit() else None,
        summary=" ".join(entry.findtext("a:summary", default="", namespaces=_ATOM).split()) or None,
        venue=journal.strip() or None,
    )


def _client(client: httpx2.AsyncClient | None) -> httpx2.AsyncClient:
    return client or httpx2.AsyncClient(headers={"User-Agent": USER_AGENT}, follow_redirects=True, timeout=60)


async def fetch_meta(arxiv_id: str, client: httpx2.AsyncClient | None = None) -> ArxivMeta:
    c = _client(client)
    try:
        r = await c.get("https://export.arxiv.org/api/query", params={"id_list": arxiv_id, "max_results": 1})
        r.raise_for_status()
        return parse_atom(r.content, arxiv_id)
    except httpx2.HTTPError as exc:
        raise ArxivError(f"could not get details for {arxiv_id} from arXiv: {exc}") from exc
    finally:
        if client is None:
            await c.aclose()


async def fetch_pdf(arxiv_id: str, client: httpx2.AsyncClient | None = None) -> bytes:
    c = _client(client)
    try:
        r = await c.get(f"https://arxiv.org/pdf/{arxiv_id}")
        r.raise_for_status()
        if not r.content.startswith(b"%PDF"):
            raise ArxivError(f"arXiv did not return a PDF for {arxiv_id}")
        return r.content
    except httpx2.HTTPError as exc:
        raise ArxivError(f"could not download {arxiv_id} from arXiv: {exc}") from exc
    finally:
        if client is None:
            await c.aclose()

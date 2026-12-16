"""Reading a Zotero library through Zotero's web API, for libraries kept on other computers."""

import asyncio
import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from typing import Any

import httpx2

from paprish_pipeline.sources.zotero import (
    _VENUE_FIELDS,
    ZoteroAnnotation,
    ZoteroCollection,
    ZoteroError,
    ZoteroItem,
    _arxiv,
    _year,
)

API = "https://api.zotero.org"
PAGE = 100
RETRIES = 3
_DOWNLOADABLE = ("imported_file", "imported_url")
_AUTHORS = ("author", "inventor", "presenter", "contributor")
# Tests stand a fake zotero.org here.
transport: httpx2.AsyncBaseTransport | None = None


@dataclass
class ZoteroAccount:
    user_id: int
    username: str
    files: bool = False


@dataclass
class WebLibrary:
    version: int
    collections: list[ZoteroCollection] = field(default_factory=list)
    items: list[ZoteroItem] = field(default_factory=list)


@asynccontextmanager
async def _session(key: str, client: httpx2.AsyncClient | None) -> AsyncIterator[httpx2.AsyncClient]:
    if client is not None:
        client.headers.update({"Zotero-API-Key": key, "Zotero-API-Version": "3"})
        yield client
        return
    async with httpx2.AsyncClient(
        headers={"Zotero-API-Key": key, "Zotero-API-Version": "3"},
        follow_redirects=True,
        timeout=60,
        transport=transport,
    ) as c:
        yield c


async def _get(c: httpx2.AsyncClient, url: str, **params: Any) -> httpx2.Response:
    for attempt in range(RETRIES + 1):
        try:
            r = await c.get(url, params=params or None)
        except httpx2.HTTPError as exc:
            raise ZoteroError(f"Could not reach Zotero: {exc}") from exc
        # Zotero asks clients to slow down with 429 or 503 and a Retry-After.
        if r.status_code in (429, 503) and attempt < RETRIES:
            await asyncio.sleep(min(float(r.headers.get("Retry-After", 2 * (attempt + 1))), 30))
            continue
        return r
    return r


async def check_key(key: str, client: httpx2.AsyncClient | None = None) -> ZoteroAccount:
    """Whose library a key opens, and whether it can fetch files."""
    async with _session(key, client) as c:
        r = await _get(c, f"{API}/keys/current")
        if r.status_code in (403, 404):
            raise ZoteroError("Zotero doesn't know this key.")
        if r.status_code != 200:
            raise ZoteroError(f"Zotero answered {r.status_code} when checking the key.")
        body = r.json()
    user = (body.get("access") or {}).get("user") or {}
    if not user.get("library"):
        raise ZoteroError("This key can't read your library. Allow library access when you make it.")
    return ZoteroAccount(
        user_id=int(body["userID"]), username=body.get("username") or "", files=bool(user.get("files"))
    )


async def _all(c: httpx2.AsyncClient, url: str, **params: Any) -> tuple[list[dict[str, Any]], int]:
    out: list[dict[str, Any]] = []
    version = 0
    while True:
        r = await _get(c, url, limit=PAGE, start=len(out), **params)
        if r.status_code == 403:
            raise ZoteroError("Zotero refused the key. Check that it is right and can read your library.")
        if r.status_code != 200:
            raise ZoteroError(f"Zotero answered {r.status_code} when listing {url.rsplit('/', 1)[-1]}.")
        version = int(r.headers.get("Last-Modified-Version", version))
        page = r.json()
        out.extend(page)
        total = int(r.headers.get("Total-Results", len(out)))
        if not page or len(out) >= total:
            return out, version


def _paths(raw: list[dict[str, Any]]) -> dict[str, str]:
    data = {c["key"]: c["data"] for c in raw}

    def name(key: str, seen: frozenset[str] = frozenset()) -> str:
        d = data[key]
        parent = d.get("parentCollection")
        if parent and parent in data and parent not in seen:
            return f"{name(parent, seen | {key})} / {d['name']}"
        return str(d["name"])

    return {key: name(key) for key in data}


def _annotation(d: dict[str, Any]) -> ZoteroAnnotation | None:
    kind = d.get("annotationType")
    if kind not in ("highlight", "note", "underline", "text"):
        return None
    try:
        pos = json.loads(d.get("annotationPosition") or "{}")
        rects = [(float(a), float(b), float(c), float(e)) for a, b, c, e in pos.get("rects", [])]
        page = int(pos["pageIndex"])
    except ValueError, KeyError, TypeError:
        return None
    if not rects:
        return None
    return ZoteroAnnotation(
        kind=kind,
        page_index=page,
        rects=rects,
        text=d.get("annotationText") or "",
        comment=d.get("annotationComment") or "",
        color=d.get("annotationColor") or "#ffd400",
    )


def to_library(version: int, raw_collections: list[dict[str, Any]], raw_items: list[dict[str, Any]]) -> WebLibrary:
    """The same records the local reader gives, from the API's JSON."""
    paths = _paths(raw_collections)
    items: dict[str, ZoteroItem] = {}
    attachments: list[dict[str, Any]] = []
    notes: dict[str, list[tuple[str, ZoteroAnnotation]]] = {}
    for entry in raw_items:
        d = entry["data"]
        kind = d.get("itemType")
        if kind == "attachment":
            attachments.append(d)
            continue
        if kind == "annotation":
            if (ann := _annotation(d)) and d.get("parentItem"):
                notes.setdefault(d["parentItem"], []).append((d.get("annotationSortIndex") or "", ann))
            continue
        if kind == "note":
            continue
        fields = {k: v for k, v in d.items() if isinstance(v, str)}
        authors = [
            (c.get("name") or " ".join(p for p in (c.get("firstName"), c.get("lastName")) if p)).strip()
            for c in d.get("creators", [])
            if c.get("creatorType") in _AUTHORS
        ]
        items[d["key"]] = ZoteroItem(
            key=d["key"],
            title=(fields.get("title") or "Untitled").strip(),
            authors=[a for a in authors if a],
            year=_year(fields.get("date")),
            venue=next((fields[f] for f in _VENUE_FIELDS if fields.get(f)), None),
            doi=fields.get("DOI") or None,
            abstract=" ".join((fields.get("abstractNote") or "").split()) or None,
            arxiv_id=_arxiv(fields),
            item_type=kind,
            tags=sorted(t["tag"] for t in d.get("tags", [])),
            collections=[paths[k] for k in d.get("collections", []) if k in paths],
        )
    for att in sorted(attachments, key=lambda a: a.get("dateAdded") or ""):
        item = items.get(att.get("parentItem") or "")
        if item is None or item.has_pdf or att.get("contentType") != "application/pdf":
            continue
        if att.get("linkMode") not in _DOWNLOADABLE:
            continue
        item.file = att["key"]
        item.annotations = [a for _, a in sorted(notes.get(att["key"], []), key=lambda n: n[0])]

    counts = {name: ZoteroCollection(key=key, name=name) for key, name in paths.items()}
    for item in items.values():
        for name in item.collections:
            counts[name].items += 1
            counts[name].with_pdf += item.has_pdf
    return WebLibrary(
        version=version,
        collections=sorted(counts.values(), key=lambda c: c.name.lower()),
        items=list(items.values()),
    )


async def read_library(
    key: str, user_id: int, cached: WebLibrary | None = None, client: httpx2.AsyncClient | None = None
) -> WebLibrary:
    """The whole library, or `cached` unchanged when Zotero says nothing changed since it."""
    base = f"{API}/users/{user_id}"
    async with _session(key, client) as c:
        if cached is not None:
            r = await _get(c, f"{base}/collections", limit=1)
            if int(r.headers.get("Last-Modified-Version", -1)) == cached.version:
                return cached
        collections, _ = await _all(c, f"{base}/collections")
        items, version = await _all(c, f"{base}/items", sort="dateAdded", direction="asc")
    return to_library(version, collections, items)


async def download(key: str, user_id: int, item: ZoteroItem, client: httpx2.AsyncClient | None = None) -> bytes:
    if item.file is None:
        raise ZoteroError("no PDF")
    async with _session(key, client) as c:
        r = await _get(c, f"{API}/users/{user_id}/items/{item.file}/file")
    if r.status_code == 403:
        raise ZoteroError("Your key can't fetch files. Allow file access when you make it")
    if r.status_code == 404:
        raise ZoteroError("Zotero keeps no copy of the PDF online (it may sync files with WebDAV)")
    if r.status_code != 200:
        raise ZoteroError(f"Zotero answered {r.status_code} for the PDF")
    return r.content

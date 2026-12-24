"""Reads the user's Zotero library and brings in its papers, collections, tags and highlights."""

import asyncio
import hashlib
import json
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path

import structlog

from papergraph import (
    AnnotationIn,
    BBox,
    PaperStatus,
    ZoteroCollection,
    ZoteroImport,
    ZoteroImportResult,
    ZoteroStatus,
    kinds,
)
from paprish_api.config import get_settings
from paprish_api.papers.library import Library
from paprish_pipeline.parse.pdf import Frame, PdfError, page_frames
from paprish_pipeline.sources import zotero as z
from paprish_pipeline.sources import zotero_web as zw

log = structlog.get_logger()

FOLDER_SETTING = "zotero_dir"
WEB_SETTING = "zotero_web"

_web_libraries: dict[int, zw.WebLibrary] = {}


@dataclass
class Source:
    """Where a library is read from: the Zotero data folder on this computer, or zotero.org."""

    read: Callable[[], Awaitable[tuple[list[z.ZoteroCollection], list[z.ZoteroItem]]]]
    pdf: Callable[[z.ZoteroItem], Awaitable[bytes]]


def local_source(zotero_dir: Path) -> Source:
    async def pdf(item: z.ZoteroItem) -> bytes:
        assert item.pdf is not None
        return await asyncio.to_thread(item.pdf.read_bytes)

    return Source(read=lambda: asyncio.to_thread(z.read_library, zotero_dir), pdf=pdf)


async def web_account(library: Library) -> tuple[str, zw.ZoteroAccount] | None:
    """The saved key and whose library it opens; None before a key is saved."""
    raw = await library.stores.settings.get(WEB_SETTING)
    if not raw:
        return None
    saved = json.loads(raw)
    account = zw.ZoteroAccount(user_id=saved["user_id"], username=saved["username"], files=saved["files"])
    return saved["key"], account


async def save_web_key(library: Library, key: str) -> zw.ZoteroAccount:
    """Raises ZoteroError when Zotero does not take the key."""
    account = await zw.check_key(key.strip())
    body = {"key": key.strip(), "user_id": account.user_id, "username": account.username, "files": account.files}
    await library.stores.settings.put(WEB_SETTING, json.dumps(body))
    return account


def web_source(key: str, account: zw.ZoteroAccount) -> Source:
    async def read() -> tuple[list[z.ZoteroCollection], list[z.ZoteroItem]]:
        found = await zw.read_library(key, account.user_id, _web_libraries.get(account.user_id))
        _web_libraries[account.user_id] = found
        return found.collections, found.items

    return Source(read=read, pdf=lambda item: zw.download(key, account.user_id, item))


# Zotero's eight annotation colours, mapped to the reader's highlighter set.
_COLOURS = {
    "#ffd400": "yellow",
    "#ff6666": "red",
    "#5fb236": "green",
    "#2ea8e5": "blue",
    "#a28ae5": "purple",
    "#e56eee": "purple",
    "#f19837": "orange",
    "#aaaaaa": "gray",
}
_RGB = {
    "yellow": (255, 212, 0),
    "red": (255, 102, 102),
    "green": (95, 178, 54),
    "blue": (46, 168, 229),
    "purple": (162, 138, 229),
    "orange": (241, 152, 55),
    "gray": (170, 170, 170),
}


def colour(hex_value: str) -> str:
    value = hex_value.strip().lower()
    if value in _COLOURS:
        return _COLOURS[value]
    try:
        rgb = tuple(int(value[i : i + 2], 16) for i in (1, 3, 5))
    except ValueError:
        return "yellow"
    return min(_RGB, key=lambda name: sum((a - b) ** 2 for a, b in zip(_RGB[name], rgb, strict=True)))


def to_annotation(ann: z.ZoteroAnnotation, frames: list[Frame]) -> AnnotationIn | None:
    """Zotero keeps places in the PDF's own space; ours are on the page as it shows."""
    if not 0 <= ann.page_index < len(frames):
        return None
    page = ann.page_index + 1
    placed = (frames[ann.page_index].place(*rect) for rect in ann.rects)
    boxes = [BBox(page=page, x0=x0, y0=y0, x1=x1, y1=y1) for x0, y0, x1, y1 in placed]
    if ann.kind in ("highlight", "underline"):
        return AnnotationIn(
            kind="highlight",
            page=page,
            bboxes=boxes,
            quote=ann.text or None,
            color=colour(ann.color),
            comment=ann.comment,
        )
    return AnnotationIn(
        kind="note", page=page, bboxes=boxes[:1], color=colour(ann.color), comment=ann.comment or ann.text
    )


def _chosen(items: list[z.ZoteroItem], collections: list[z.ZoteroCollection], keys: list[str]) -> list[z.ZoteroItem]:
    if not keys:
        return items
    names = {c.name for c in collections if c.key in keys}
    # Choosing a collection brings its subcollections too, as in Zotero.
    return [i for i in items if any(n == c or n.startswith(f"{c} / ") for n in i.collections for c in names)]


def default_folder() -> Path:
    return get_settings().zotero_dir


async def folder(library: Library) -> Path:
    """The folder chosen in settings, else the configured default."""
    chosen = await library.stores.settings.get(FOLDER_SETTING)
    return Path(chosen) if chosen else default_folder()


def as_folder(raw: str) -> Path:
    """Takes the data folder or its zotero.sqlite, with ~ for home; raises ZoteroError for one without a library."""
    path = Path(raw.strip()).expanduser()
    if path.name == "zotero.sqlite":
        path = path.parent
    path = path.resolve()
    if not (path / "zotero.sqlite").is_file():
        raise z.ZoteroError(f"No Zotero library at {path}. Choose the folder that holds zotero.sqlite.")
    return path


async def _fill_kinds(library: Library, items: list[z.ZoteroItem]) -> None:
    found = {i.key: kind for i in items if (kind := kinds.from_zotero(i.item_type))}
    if found:
        await library.stores.papers.fill_kinds(found)


async def zotero_status(
    library: Library, source: Source, path: str = "", account: str | None = None, files: bool = True
) -> ZoteroStatus:
    """`path` names a folder on this computer; `account` a library on zotero.org."""
    where = ZoteroStatus(found=False, path=path, default_path=str(default_folder()), account=account, files=files)
    try:
        collections, items = await source.read()
    except z.ZoteroError as exc:
        return where.model_copy(update={"error": str(exc)})
    known = await library.stores.papers.zotero_keys()
    await _fill_kinds(library, [i for i in items if i.key in known])
    with_pdf = [i for i in items if i.has_pdf]
    return where.model_copy(
        update={
            "found": True,
            "collections": [
                ZoteroCollection(key=c.key, name=c.name, items=c.items, with_pdf=c.with_pdf) for c in collections
            ],
            "with_pdf": len(with_pdf),
            "without_pdf": len(items) - len(with_pdf),
            "imported": sum(1 for i in with_pdf if i.key in known),
        }
    )


async def import_items(library: Library, source: Source, request: ZoteroImport) -> ZoteroImportResult:
    """Raises ZoteroError when the library cannot be read."""
    collections, items = await source.read()
    chosen = _chosen(items, collections, request.collections)
    known = await library.stores.papers.zotero_keys()
    added = skipped = notes = 0
    failed: list[str] = []
    for item in chosen:
        if not item.has_pdf:
            continue
        if item.key in known:
            await _fill_kinds(library, [item])
            skipped += 1
            continue
        try:
            data = await source.pdf(item)
            digest = hashlib.sha256(data).hexdigest()
            if await library.stores.papers.find(arxiv_id=item.arxiv_id, sha256=digest):
                skipped += 1
                continue
            frames = await asyncio.to_thread(page_frames, data)
        except (OSError, PdfError) as exc:  # ZoteroError is an OSError
            failed.append(f"{item.title}: {exc}")
            continue
        paper = await library.stores.papers.create(
            title=item.title,
            authors=item.authors,
            year=item.year,
            venue=item.venue,
            arxiv_id=item.arxiv_id,
            doi=item.doi,
            abstract=item.abstract,
            sha256=digest,
            source="zotero",
            status=PaperStatus.PARSING,
            zotero_key=item.key,
            tags=item.tags,
            collections=item.collections,
            kind=kinds.from_zotero(item.item_type),
        )
        library.stores.papers.write_pdf(paper.id, data)
        if request.annotations:
            for ann in item.annotations:
                converted = to_annotation(ann, frames)
                if converted:
                    await library.stores.annotations.add(paper.id, converted)
                    notes += 1
        # Imports never start the model by themselves, whatever the auto-map setting says.
        library.start(paper.id)
        added += 1
    log.info("zotero import", added=added, skipped=skipped, annotations=notes, failed=len(failed))
    return ZoteroImportResult(
        added=added,
        skipped=skipped,
        without_pdf=sum(1 for i in chosen if not i.has_pdf),
        annotations=notes,
        failed=failed,
    )

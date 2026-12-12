"""Imports papers, their collections and tags, and their highlights from the user's Zotero library."""

import asyncio
import hashlib
from pathlib import Path

import structlog
from fastapi import APIRouter, HTTPException, Request, status

from papergraph import (
    AnnotationIn,
    BBox,
    PaperStatus,
    ZoteroCollection,
    ZoteroFolder,
    ZoteroImport,
    ZoteroImportResult,
    ZoteroStatus,
)
from paprish_api.library import Library
from paprish_api.settings import get_settings
from paprish_pipeline import zotero as z
from paprish_pipeline.pdf import PdfError, page_info

log = structlog.get_logger()

router = APIRouter(tags=["zotero"])

FOLDER_SETTING = "zotero_dir"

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


def to_annotation(ann: z.ZoteroAnnotation, heights: list[float]) -> AnnotationIn | None:
    """Zotero rects have their origin at the bottom left of the page; ours at the top left."""
    if not 0 <= ann.page_index < len(heights):
        return None
    page = ann.page_index + 1
    h = heights[ann.page_index]
    boxes = [BBox(page=page, x0=x0, y0=h - y1, x1=x1, y1=h - y0) for x0, y0, x1, y1 in ann.rects]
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


def _get_library(request: Request) -> Library:
    library: Library | None = request.app.state.library
    if library is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The library database is not available")
    return library


async def folder(library: Library) -> Path:
    """The folder chosen in settings, else the configured default."""
    chosen = await library.store.setting(FOLDER_SETTING)
    return Path(chosen) if chosen else get_settings().zotero_dir


def as_folder(raw: str) -> Path:
    """Takes the data folder or its zotero.sqlite, with ~ for home, and refuses one without a library."""
    path = Path(raw.strip()).expanduser()
    if path.name == "zotero.sqlite":
        path = path.parent
    path = path.resolve()
    if not (path / "zotero.sqlite").is_file():
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            f"No Zotero library at {path}. Choose the folder that holds zotero.sqlite.",
        )
    return path


async def zotero_status(library: Library, zotero_dir: Path) -> ZoteroStatus:
    default = str(get_settings().zotero_dir)
    try:
        collections, items = await asyncio.to_thread(z.read_library, zotero_dir)
    except z.ZoteroError as exc:
        return ZoteroStatus(found=False, path=str(zotero_dir), default_path=default, error=str(exc))
    known = await library.store.zotero_keys()
    with_pdf = [i for i in items if i.pdf]
    return ZoteroStatus(
        found=True,
        path=str(zotero_dir),
        default_path=default,
        collections=[ZoteroCollection(key=c.key, name=c.name, items=c.items, with_pdf=c.with_pdf) for c in collections],
        with_pdf=len(with_pdf),
        without_pdf=len(items) - len(with_pdf),
        imported=sum(1 for i in with_pdf if i.key in known),
    )


async def import_items(library: Library, zotero_dir: Path, request: ZoteroImport) -> ZoteroImportResult:
    try:
        collections, items = await asyncio.to_thread(z.read_library, zotero_dir)
    except z.ZoteroError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    chosen = _chosen(items, collections, request.collections)
    known = await library.store.zotero_keys()
    added = skipped = notes = 0
    failed: list[str] = []
    for item in chosen:
        if item.pdf is None:
            continue
        if item.key in known:
            skipped += 1
            continue
        try:
            data = await asyncio.to_thread(item.pdf.read_bytes)
            digest = hashlib.sha256(data).hexdigest()
            if await library.store.find(arxiv_id=item.arxiv_id, sha256=digest):
                skipped += 1
                continue
            heights = [p.height for p in await asyncio.to_thread(page_info, data)]
        except (OSError, PdfError) as exc:
            failed.append(f"{item.title}: {exc}")
            continue
        paper = await library.store.create_paper(
            title=item.title,
            authors=item.authors,
            year=item.year,
            venue=item.venue,
            arxiv_id=item.arxiv_id,
            sha256=digest,
            source="zotero",
            status=PaperStatus.PARSING,
            zotero_key=item.key,
            tags=item.tags,
            collections=item.collections,
        )
        library.store.write_pdf(paper.id, data)
        if request.annotations:
            for ann in item.annotations:
                converted = to_annotation(ann, heights)
                if converted:
                    await library.store.add_annotation(paper.id, converted)
                    notes += 1
        # Imports never start the model by themselves, whatever the auto-map setting says.
        library.start(paper.id)
        added += 1
    log.info("zotero import", added=added, skipped=skipped, annotations=notes, failed=len(failed))
    return ZoteroImportResult(
        added=added,
        skipped=skipped,
        without_pdf=sum(1 for i in chosen if i.pdf is None),
        annotations=notes,
        failed=failed,
    )


@router.get("/zotero")
async def get_zotero(request: Request) -> ZoteroStatus:
    library = _get_library(request)
    return await zotero_status(library, await folder(library))


@router.put("/zotero/folder")
async def put_zotero_folder(request: Request, body: ZoteroFolder) -> ZoteroStatus:
    library = _get_library(request)
    path = await asyncio.to_thread(as_folder, body.path)
    await library.store.put_setting(FOLDER_SETTING, str(path))
    return await zotero_status(library, path)


@router.delete("/zotero/folder")
async def reset_zotero_folder(request: Request) -> ZoteroStatus:
    """Goes back to the configured default folder."""
    library = _get_library(request)
    await library.store.delete_setting(FOLDER_SETTING)
    return await zotero_status(library, get_settings().zotero_dir)


@router.post("/zotero/import")
async def post_zotero_import(request: Request, body: ZoteroImport) -> ZoteroImportResult:
    library = _get_library(request)
    return await import_items(library, await folder(library), body)

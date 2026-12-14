"""Reads the user's Zotero library and brings in its papers, collections, tags and highlights."""

import asyncio
import hashlib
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
from paprish_pipeline.parse.pdf import PdfError, page_info
from paprish_pipeline.sources import zotero as z

log = structlog.get_logger()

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


async def zotero_status(library: Library, zotero_dir: Path) -> ZoteroStatus:
    default = str(default_folder())
    try:
        collections, items = await asyncio.to_thread(z.read_library, zotero_dir)
    except z.ZoteroError as exc:
        return ZoteroStatus(found=False, path=str(zotero_dir), default_path=default, error=str(exc))
    known = await library.stores.papers.zotero_keys()
    await _fill_kinds(library, [i for i in items if i.key in known])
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
    """Raises ZoteroError when the library cannot be read."""
    collections, items = await asyncio.to_thread(z.read_library, zotero_dir)
    chosen = _chosen(items, collections, request.collections)
    known = await library.stores.papers.zotero_keys()
    added = skipped = notes = 0
    failed: list[str] = []
    for item in chosen:
        if item.pdf is None:
            continue
        if item.key in known:
            await _fill_kinds(library, [item])
            skipped += 1
            continue
        try:
            data = await asyncio.to_thread(item.pdf.read_bytes)
            digest = hashlib.sha256(data).hexdigest()
            if await library.stores.papers.find(arxiv_id=item.arxiv_id, sha256=digest):
                skipped += 1
                continue
            heights = [p.height for p in await asyncio.to_thread(page_info, data)]
        except (OSError, PdfError) as exc:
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
                converted = to_annotation(ann, heights)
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
        without_pdf=sum(1 for i in chosen if i.pdf is None),
        annotations=notes,
        failed=failed,
    )

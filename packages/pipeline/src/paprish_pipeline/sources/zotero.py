"""Reads a Zotero library from a copy of zotero.sqlite and its storage folder; never writes to Zotero."""

import json
import re
import shutil
import sqlite3
import tempfile
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path

from paprish_pipeline.sources.arxiv import ArxivError, parse_arxiv_id

# linkMode in itemAttachments: imported file, imported from a URL, linked file, linked URL.
_IMPORTED = (0, 1)
_LINKED_FILE = 2
_VENUE_FIELDS = ("publicationTitle", "proceedingsTitle", "conferenceName", "bookTitle", "institution", "publisher")
_ARXIV_DOI = re.compile(r"10\.48550/arxiv\.(.+)", re.IGNORECASE)
_ARXIV_EXTRA = re.compile(r"arxiv:\s*(\S+)", re.IGNORECASE)


class ZoteroError(OSError):
    pass


@dataclass
class ZoteroCollection:
    key: str
    name: str
    items: int = 0
    with_pdf: int = 0


@dataclass
class ZoteroAnnotation:
    kind: str
    """highlight, underline, note or text, as Zotero names them."""

    page_index: int
    rects: list[tuple[float, float, float, float]]
    """PDF points with the origin at the bottom left, as Zotero stores them."""

    text: str
    comment: str
    color: str


@dataclass
class ZoteroItem:
    key: str
    title: str
    authors: list[str] = field(default_factory=list)
    year: int | None = None
    venue: str | None = None
    doi: str | None = None
    abstract: str | None = None
    arxiv_id: str | None = None
    item_type: str | None = None
    tags: list[str] = field(default_factory=list)
    collections: list[str] = field(default_factory=list)
    pdf: Path | None = None
    file: str | None = None  # the PDF attachment's key on zotero.org
    annotations: list[ZoteroAnnotation] = field(default_factory=list)

    @property
    def has_pdf(self) -> bool:
        return self.pdf is not None or self.file is not None


_ANNOTATION_KIND = {1: "highlight", 2: "note", 5: "underline", 6: "text"}


@contextmanager
def snapshot(data_dir: Path) -> Iterator[sqlite3.Connection]:
    """Zotero keeps its database locked while it runs, so we read a private copy."""
    source = data_dir / "zotero.sqlite"
    if not source.exists():
        raise ZoteroError(f"no Zotero library at {data_dir}")
    with tempfile.TemporaryDirectory(prefix="paprish-zotero-") as tmp:
        copy = Path(tmp) / "zotero.sqlite"
        shutil.copyfile(source, copy)
        wal = source.with_name("zotero.sqlite-wal")
        if wal.exists():
            shutil.copyfile(wal, copy.with_name("zotero.sqlite-wal"))
        conn = sqlite3.connect(copy)
        conn.row_factory = sqlite3.Row
        try:
            yield conn
        except sqlite3.DatabaseError as exc:
            raise ZoteroError(f"couldn't read your Zotero library: {exc}") from exc
        finally:
            conn.close()


def _collection_paths(conn: sqlite3.Connection) -> dict[int, tuple[str, str]]:
    """collectionID to (key, "Parent / Child" name)."""
    rows = {r["collectionID"]: r for r in conn.execute("select * from collections where libraryID = 1")}

    def name(cid: int, seen: frozenset[int] = frozenset()) -> str:
        row = rows[cid]
        parent = row["parentCollectionID"]
        if parent in rows and parent not in seen:
            return f"{name(parent, seen | {cid})} / {row['collectionName']}"
        return str(row["collectionName"])

    return {cid: (r["key"], name(cid)) for cid, r in rows.items()}


def _pdf_path(data_dir: Path, attachment_key: str, link_mode: int, path: str | None) -> Path | None:
    if not path:
        return None
    if link_mode in _IMPORTED and path.startswith("storage:"):
        found = data_dir / "storage" / attachment_key / path.removeprefix("storage:")
    elif link_mode == _LINKED_FILE and not path.startswith("attachments:"):
        found = Path(path)
    else:
        # Paths relative to Zotero's "linked attachment base directory" need a preference we do not read.
        return None
    return found if found.is_file() else None


def _year(date: str | None) -> int | None:
    m = re.match(r"(\d{4})", date or "")
    return int(m.group(1)) if m else None


def _arxiv(fields: dict[str, str]) -> str | None:
    candidates = [fields.get("archiveID", ""), fields.get("url", "")]
    if m := _ARXIV_DOI.match(fields.get("DOI", "")):
        candidates.append(m.group(1))
    if m := _ARXIV_EXTRA.search(fields.get("extra", "")):
        candidates.append(m.group(1))
    for text in candidates:
        if not text:
            continue
        try:
            return parse_arxiv_id(text.removeprefix("arXiv:"))
        except ArxivError:
            continue
    return None


def _annotations(conn: sqlite3.Connection, attachment_id: int) -> list[ZoteroAnnotation]:
    out = []
    rows = conn.execute(
        """select a.type, a.text, a.comment, a.color, a.position from itemAnnotations a
           where a.parentItemID = ? and a.itemID not in (select itemID from deletedItems)
           order by a.sortIndex""",
        (attachment_id,),
    )
    for r in rows:
        kind = _ANNOTATION_KIND.get(r["type"])
        try:
            pos = json.loads(r["position"] or "{}")
            rects = [(float(a), float(b), float(c), float(d)) for a, b, c, d in pos.get("rects", [])]
            page = int(pos["pageIndex"])
        except ValueError, KeyError, TypeError:
            continue
        if kind is None or not rects:
            continue
        out.append(
            ZoteroAnnotation(
                kind=kind,
                page_index=page,
                rects=rects,
                text=r["text"] or "",
                comment=r["comment"] or "",
                color=r["color"] or "#ffd400",
            )
        )
    return out


def read_library(data_dir: Path) -> tuple[list[ZoteroCollection], list[ZoteroItem]]:
    """Regular items (not notes or attachments, not in the trash) in the user's own library, with their first PDF."""
    with snapshot(data_dir) as conn:
        collections = _collection_paths(conn)
        field_names = {r["fieldID"]: r["fieldName"] for r in conn.execute("select * from fields")}
        items: dict[int, ZoteroItem] = {}
        rows = conn.execute(
            """select i.itemID, i.key, t.typeName from items i join itemTypes t using (itemTypeID)
               where i.libraryID = 1 and t.typeName not in ('attachment', 'note', 'annotation')
               and i.itemID not in (select itemID from deletedItems)
               order by i.dateAdded"""
        )
        for row in rows:
            fields = {
                field_names[d["fieldID"]]: d["value"]
                for d in conn.execute(
                    """select d.fieldID, v.value from itemData d join itemDataValues v using (valueID)
                       where d.itemID = ?""",
                    (row["itemID"],),
                )
            }
            authors = []
            for c in conn.execute(
                """select c.firstName, c.lastName, t.creatorType from itemCreators ic
                   join creators c using (creatorID) join creatorTypes t using (creatorTypeID)
                   where ic.itemID = ? order by ic.orderIndex""",
                (row["itemID"],),
            ):
                if c["creatorType"] in ("author", "inventor", "presenter", "contributor"):
                    authors.append(" ".join(p for p in (c["firstName"], c["lastName"]) if p).strip())
            items[row["itemID"]] = ZoteroItem(
                key=row["key"],
                title=(fields.get("title") or "Untitled").strip(),
                authors=[a for a in authors if a],
                year=_year(fields.get("date")),
                venue=next((fields[f] for f in _VENUE_FIELDS if fields.get(f)), None),
                doi=fields.get("DOI") or None,
                abstract=" ".join((fields.get("abstractNote") or "").split()) or None,
                arxiv_id=_arxiv(fields),
                item_type=row["typeName"],
                tags=[
                    t["name"]
                    for t in conn.execute(
                        "select t.name from itemTags it join tags t using (tagID) where it.itemID = ? order by t.name",
                        (row["itemID"],),
                    )
                ],
                collections=[
                    collections[c["collectionID"]][1]
                    for c in conn.execute("select collectionID from collectionItems where itemID = ?", (row["itemID"],))
                    if c["collectionID"] in collections
                ],
            )

        for att in conn.execute(
            """select a.itemID, a.parentItemID, a.linkMode, a.path, i.key from itemAttachments a
               join items i using (itemID)
               where a.contentType = 'application/pdf' and a.itemID not in (select itemID from deletedItems)
               order by i.dateAdded"""
        ):
            item = items.get(att["parentItemID"])
            if item is None or item.pdf is not None:
                continue
            pdf = _pdf_path(data_dir, att["key"], att["linkMode"], att["path"])
            if pdf is not None:
                item.pdf = pdf
                item.annotations = _annotations(conn, att["itemID"])

        counts = {key: ZoteroCollection(key=key, name=name) for key, name in collections.values()}
        by_name = {c.name: c for c in counts.values()}
        for item in items.values():
            for name in item.collections:
                by_name[name].items += 1
                by_name[name].with_pdf += item.pdf is not None
        ordered = sorted(counts.values(), key=lambda c: c.name.lower())
        return ordered, list(items.values())

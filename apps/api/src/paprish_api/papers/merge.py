"""Merging one copy of a paper into another, and taking them apart again when the merged one is restored."""

import asyncio
import json
import shutil
from typing import Any

import structlog
from sqlalchemy import Executable, RowMapping, delete, insert, select, update
from sqlalchemy.ext.asyncio import AsyncConnection

from papergraph import PaperRecord
from paprish_api.db import new_id, utcnow
from paprish_api.stores import Stores
from paprish_api.tables import annotations, cards, chat_messages, chats, notes, papers
from paprish_pipeline.parse.locate import Quote, find_quotes
from paprish_pipeline.parse.pdf import PdfError

log = structlog.get_logger()

type Conn = AsyncConnection
type Boxes = list[dict[str, Any]]

_DETAILS = ("authors", "year", "venue", "doi", "abstract", "kind", "arxiv_id")
_LISTS = ("tags", "collections")
_p = papers.c


async def _rows(conn: Conn, stmt: Executable) -> list[RowMapping]:
    return list((await conn.execute(stmt)).mappings())


async def _row(conn: Conn, stmt: Executable) -> RowMapping | None:
    return (await conn.execute(stmt)).mappings().first()


class _Places:
    """Where the merged copy's quotes are in the kept PDF."""

    def __init__(self, found: dict[tuple[str, int], Boxes | None], pages: int | None) -> None:
        self.found = found
        self.pages = pages

    def of(self, quote: str | None, page: int, boxes: Boxes) -> tuple[int, Boxes]:
        """Boxes are dropped when the quote is not there: a mark over the wrong words is worse than none."""
        if now := self.found.get((quote or "", page)):
            return now[0]["page"], now
        return min(page, self.pages or page), [] if quote else boxes


async def _places(stores: Stores, keep: PaperRecord, other: str) -> _Places:
    quotes = {Quote(a.quote, a.page) for a in await stores.annotations.for_paper(other) if a.quote}
    for thread in await stores.chat.threads(other):
        for m in await stores.chat.messages(thread.id):
            quotes.update(Quote(c.quote, c.page) for c in m.citations)
    for card in await stores.cards.for_paper(other):
        if card.by == "reader":
            quotes.update(Quote(s.quote, s.page) for s in card.spans)
    wanted = list(quotes)
    path = stores.papers.pdf_path(keep.id)
    boxes: list[Any] = [None] * len(wanted)
    if wanted and path.exists():
        try:
            boxes = await asyncio.to_thread(lambda: find_quotes(path.read_bytes(), wanted))
        except PdfError as exc:
            log.warning("quotes not placed", paper_id=keep.id, error=str(exc))
    found = {
        (q.text, q.page): [b.model_dump() for b in bs] if bs else None for q, bs in zip(wanted, boxes, strict=True)
    }
    return _Places(found, keep.page_count)


async def merge(stores: Stores, keep_id: str, other_id: str) -> None:
    """Moves what the reader made from one copy to the kept one, and the copy to the trash."""
    places = await _places(stores, await stores.papers.require(keep_id), other_id)
    async with stores.papers.db.begin() as conn:
        rows = await _rows(
            conn,
            select(papers)
            .where(_p.id.in_([keep_id, other_id]), _p.deleted_at.is_(None))
            .order_by(_p.id)
            .with_for_update(),
        )
        both = {r["id"]: r for r in rows}
        if len(both) < 2:
            raise KeyError(other_id)
        _copy_pictures(stores, other_id, keep_id)
        record = {
            **await _move_details(conn, both[keep_id], both[other_id]),
            "annotations": await _move_highlights(conn, keep_id, other_id, places),
            **await _move_chats(conn, keep_id, other_id, places),
            "cards": await _move_cards(conn, keep_id, other_id, places),
            "note": await _copy_notes(conn, both[keep_id], both[other_id]),
        }
        await conn.execute(
            update(papers).where(_p.id == other_id).values(deleted_at=utcnow(), merged_into=keep_id, merge=record)
        )


async def _move_details(conn: Conn, keep: RowMapping, other: RowMapping) -> dict[str, Any]:
    """Fills what the kept copy lacks, and adds the other's tags and folders."""
    filled = {k: other[k] for k in _DETAILS if other[k] and not keep[k]}
    if "arxiv_id" in filled:
        await conn.execute(update(papers).where(_p.id == other["id"]).values(arxiv_id=None))
    added = {k: [x for x in other[k] if x not in keep[k]] for k in _LISTS}
    values = {**filled, **{k: [*keep[k], *new] for k, new in added.items() if new}}
    await conn.execute(update(papers).where(_p.id == keep["id"]).values(**values, updated_at=utcnow()))
    return {"filled": filled, "added": added}


async def _move_highlights(conn: Conn, keep: str, other: str, places: _Places) -> list[dict[str, Any]]:
    a = annotations.c
    here = {
        (r["quote"], r["page"])
        for r in await _rows(conn, select(a.quote, a.page).where(a.paper_id == keep, a.quote != ""))
    }
    moved = []
    for r in await _rows(conn, select(annotations).where(a.paper_id == other)):
        page, boxes = places.of(r["quote"], r["page"], r["bboxes"])
        if (r["quote"], page) in here and not r["comment"]:
            continue
        # Topics belong to the other copy's map.
        await conn.execute(
            update(annotations).where(a.id == r["id"]).values(paper_id=keep, page=page, bboxes=boxes, node_id=None)
        )
        moved.append({"id": r["id"], "page": r["page"], "bboxes": r["bboxes"], "node_id": r["node_id"]})
    return moved


async def _move_chats(conn: Conn, keep: str, other: str, places: _Places) -> dict[str, Any]:
    m = chat_messages.c
    citations = {}
    for row in await _rows(conn, select(m.id, m.citations).where(m.paper_id == other)):
        if not row["citations"]:
            continue
        citations[row["id"]] = row["citations"]
        now = []
        for c in row["citations"]:
            page, boxes = places.of(c["quote"], c["page"], c["bboxes"])
            now.append({**c, "page": page, "bboxes": boxes})
        await conn.execute(update(chat_messages).where(m.id == row["id"]).values(citations=now))
    moved = await _rows(
        conn, update(chats).where(chats.c.paper_id == other).values(paper_id=keep).returning(chats.c.id)
    )
    await conn.execute(update(chat_messages).where(m.paper_id == other).values(paper_id=keep))
    return {"chats": [c["id"] for c in moved], "citations": citations}


async def _move_cards(conn: Conn, keep: str, other: str, places: _Places) -> list[dict[str, Any]]:
    """Moves the cards the reader made; the others belong to the other copy's text and map."""
    moved = []
    c = cards.c
    for row in await _rows(conn, select(c.id, c.body).where(c.paper_id == other, c.made_by == "reader")):
        body = json.loads(json.dumps(row["body"]).replace(*_picture_paths(other, keep)))
        for span in body["spans"]:
            span["page"], span["bboxes"] = places.of(span["quote"], span["page"], span["bboxes"])
            span["sentence_ids"] = []
        await conn.execute(update(cards).where(c.id == row["id"]).values(paper_id=keep, body=body))
        moved.append({"id": row["id"], "body": row["body"]})
    return moved


def _picture_paths(was: str, now: str) -> tuple[str, str]:
    return f"/papers/{was}/notebook/pictures/", f"/papers/{now}/notebook/pictures/"


def _copy_pictures(stores: Stores, other: str, keep: str) -> None:
    pictures = stores.papers.pdf_path(other).with_name("notes")
    if pictures.is_dir():
        shutil.copytree(pictures, stores.papers.pdf_path(keep).with_name("notes"), dirs_exist_ok=True)


async def _copy_notes(conn: Conn, keep: RowMapping, other: RowMapping) -> dict[str, Any] | None:
    """Adds the other's notes below the kept ones. They are copied, so the other still has its own in the trash."""
    note = await _row(conn, select(notes).where(notes.c.paper_id == other["id"]))
    if note is None:
        return None
    was, now = _picture_paths(other["id"], keep["id"])
    doc, text = json.loads(json.dumps(note["doc"]).replace(was, now)), note["text"].replace(was, now)
    mine = await _row(conn, select(notes).where(notes.c.paper_id == keep["id"]))
    if mine is None:
        await conn.execute(
            insert(notes).values(id=new_id(), paper_id=keep["id"], title=note["title"], doc=doc, text=text)
        )
        return {"before": None, "text": text}
    both = {**mine["doc"], "content": [*mine["doc"].get("content", []), {"type": "horizontalRule"}, *doc["content"]]}
    joined = f"{mine['text']}\n\n---\n\n{text}"
    await _set_note(conn, keep["id"], both, joined)
    return {"before": {"doc": mine["doc"], "text": mine["text"]}, "text": joined}


async def _set_note(conn: Conn, paper_id: str, doc: dict[str, Any], text: str) -> None:
    await conn.execute(
        update(notes)
        .where(notes.c.paper_id == paper_id)
        .values(doc=doc, text=text, version=notes.c.version + 1, updated_at=utcnow())
    )


async def restore(stores: Stores, paper_id: str) -> None:
    """Takes a paper out of the trash, first taking back what a merge gave away."""
    async with stores.papers.db.begin() as conn:
        row = await _row(
            conn,
            select(_p.merged_into, _p.merge).where(_p.id == paper_id, _p.deleted_at.isnot(None)).with_for_update(),
        )
        if row is None:
            raise KeyError(paper_id)
        if row["merge"]:
            await _take_back(conn, paper_id, row["merged_into"], row["merge"])
        await conn.execute(
            update(papers).where(_p.id == paper_id).values(deleted_at=None, merged_into=None, merge=None)
        )


async def _take_back(conn: Conn, paper_id: str, kept: str | None, record: dict[str, Any]) -> None:
    for a in record["annotations"]:
        await conn.execute(
            update(annotations)
            .where(annotations.c.id == a["id"])
            .values(paper_id=paper_id, page=a["page"], bboxes=a["bboxes"], node_id=a["node_id"])
        )
    for c in record.get("cards", []):
        await conn.execute(update(cards).where(cards.c.id == c["id"]).values(paper_id=paper_id, body=c["body"]))
    await conn.execute(update(chats).where(chats.c.id.in_(record["chats"])).values(paper_id=paper_id))
    m = chat_messages.c
    await conn.execute(update(chat_messages).where(m.chat_id.in_(record["chats"])).values(paper_id=paper_id))
    for message, citations in record["citations"].items():
        await conn.execute(update(chat_messages).where(m.id == message).values(citations=citations))

    keep = await _row(conn, select(papers).where(_p.id == kept).with_for_update()) if kept else None
    if keep is None:
        return
    # Only what the merge gave and the reader has not changed since.
    filled = [k for k, v in record["filled"].items() if keep[k] == v]
    values: dict[str, Any] = {k: [x for x in keep[k] if x not in new] for k, new in record["added"].items() if new}
    cleared: dict[str, Any] = {k: [] if k == "authors" else None for k in filled}
    await conn.execute(update(papers).where(_p.id == kept).values(**cleared, **values, updated_at=utcnow()))
    if "arxiv_id" in filled:
        await conn.execute(update(papers).where(_p.id == paper_id).values(arxiv_id=record["filled"]["arxiv_id"]))

    if note := record["note"]:
        text = await conn.scalar(select(notes.c.text).where(notes.c.paper_id == kept))
        if text is None or text != note["text"]:
            return
        if note["before"] is None:
            await conn.execute(delete(notes).where(notes.c.paper_id == kept))
        else:
            await _set_note(conn, keep["id"], note["before"]["doc"], note["before"]["text"])

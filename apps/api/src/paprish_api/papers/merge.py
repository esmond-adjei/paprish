"""Merging one copy of a paper into another, and taking them apart again when the merged one is restored."""

import asyncio
import json
import shutil
from typing import Any

import asyncpg
import structlog

from papergraph import PaperRecord
from paprish_api.db import new_id
from paprish_api.stores import Stores
from paprish_pipeline.parse.locate import Quote, find_quotes
from paprish_pipeline.parse.pdf import PdfError

log = structlog.get_logger()

type Conn = asyncpg.pool.PoolConnectionProxy[asyncpg.Record]
type Boxes = list[dict[str, Any]]

_DETAILS = ("authors", "year", "venue", "doi", "abstract", "kind", "arxiv_id")
_LISTS = ("tags", "collections")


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
    async with stores.papers.pool.acquire() as conn, conn.transaction():
        rows = await conn.fetch(
            "select * from papers where id = any($1) and deleted_at is null order by id for update",
            [keep_id, other_id],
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
            "note": await _copy_notes(conn, stores, both[keep_id], both[other_id]),
        }
        await conn.execute(
            "update papers set deleted_at = now(), merged_into = $2, merge = $3 where id = $1",
            other_id,
            keep_id,
            record,
        )


async def _move_details(conn: Conn, keep: asyncpg.Record, other: asyncpg.Record) -> dict[str, Any]:
    """Fills what the kept copy lacks, and adds the other's tags and folders."""
    filled = {k: other[k] for k in _DETAILS if other[k] and not keep[k]}
    if "arxiv_id" in filled:
        await conn.execute("update papers set arxiv_id = null where id = $1", other["id"])
    added = {k: [x for x in other[k] if x not in keep[k]] for k in _LISTS}
    values = {**filled, **{k: [*keep[k], *new] for k, new in added.items() if new}}
    sets = "".join(f", {k} = ${i + 2}" for i, k in enumerate(values))
    await conn.execute(f"update papers set updated_at = now(){sets} where id = $1", keep["id"], *values.values())
    return {"filled": filled, "added": added}


async def _move_highlights(conn: Conn, keep: str, other: str, places: _Places) -> list[dict[str, Any]]:
    here = {
        (r["quote"], r["page"])
        for r in await conn.fetch("select quote, page from annotations where paper_id = $1 and quote <> ''", keep)
    }
    moved = []
    for a in await conn.fetch("select * from annotations where paper_id = $1", other):
        page, boxes = places.of(a["quote"], a["page"], a["bboxes"])
        if (a["quote"], page) in here and not a["comment"]:
            continue
        # Topics belong to the other copy's map.
        await conn.execute(
            "update annotations set paper_id = $2, page = $3, bboxes = $4, node_id = null where id = $1",
            a["id"],
            keep,
            page,
            boxes,
        )
        moved.append({"id": a["id"], "page": a["page"], "bboxes": a["bboxes"], "node_id": a["node_id"]})
    return moved


async def _move_chats(conn: Conn, keep: str, other: str, places: _Places) -> dict[str, Any]:
    citations = {}
    for m in await conn.fetch("select id, citations from chat_messages where paper_id = $1", other):
        if not m["citations"]:
            continue
        citations[m["id"]] = m["citations"]
        now = []
        for c in m["citations"]:
            page, boxes = places.of(c["quote"], c["page"], c["bboxes"])
            now.append({**c, "page": page, "bboxes": boxes})
        await conn.execute("update chat_messages set citations = $2 where id = $1", m["id"], now)
    chats = await conn.fetch("update chats set paper_id = $2 where paper_id = $1 returning id", other, keep)
    await conn.execute("update chat_messages set paper_id = $2 where paper_id = $1", other, keep)
    return {"chats": [c["id"] for c in chats], "citations": citations}


async def _move_cards(conn: Conn, keep: str, other: str, places: _Places) -> list[dict[str, Any]]:
    """Moves the cards the reader made; the others belong to the other copy's text and map."""
    moved = []
    for c in await conn.fetch("select id, body from cards where paper_id = $1 and made_by = 'reader'", other):
        body = json.loads(json.dumps(c["body"]).replace(*_picture_paths(other, keep)))
        for span in body["spans"]:
            span["page"], span["bboxes"] = places.of(span["quote"], span["page"], span["bboxes"])
            span["sentence_ids"] = []
        await conn.execute("update cards set paper_id = $2, body = $3 where id = $1", c["id"], keep, body)
        moved.append({"id": c["id"], "body": c["body"]})
    return moved


def _picture_paths(was: str, now: str) -> tuple[str, str]:
    return f"/papers/{was}/notebook/pictures/", f"/papers/{now}/notebook/pictures/"


def _copy_pictures(stores: Stores, other: str, keep: str) -> None:
    pictures = stores.papers.pdf_path(other).with_name("notes")
    if pictures.is_dir():
        shutil.copytree(pictures, stores.papers.pdf_path(keep).with_name("notes"), dirs_exist_ok=True)


async def _copy_notes(conn: Conn, stores: Stores, keep: asyncpg.Record, other: asyncpg.Record) -> dict[str, Any] | None:
    """Adds the other's notes below the kept ones. They are copied, so the other still has its own in the trash."""
    note = await conn.fetchrow("select * from notes where paper_id = $1", other["id"])
    if note is None:
        return None
    was, now = _picture_paths(other["id"], keep["id"])
    doc, text = json.loads(json.dumps(note["doc"]).replace(was, now)), note["text"].replace(was, now)
    mine = await conn.fetchrow("select * from notes where paper_id = $1", keep["id"])
    if mine is None:
        await conn.execute(
            "insert into notes (id, paper_id, title, doc, text) values ($1, $2, $3, $4, $5)",
            new_id(),
            keep["id"],
            note["title"],
            doc,
            text,
        )
        return {"before": None, "text": text}
    both = {**mine["doc"], "content": [*mine["doc"].get("content", []), {"type": "horizontalRule"}, *doc["content"]]}
    joined = f"{mine['text']}\n\n---\n\n{text}"
    await _set_note(conn, keep["id"], both, joined)
    return {"before": {"doc": mine["doc"], "text": mine["text"]}, "text": joined}


async def _set_note(conn: Conn, paper_id: str, doc: dict[str, Any], text: str) -> None:
    await conn.execute(
        "update notes set doc = $2, text = $3, version = version + 1, updated_at = now() where paper_id = $1",
        paper_id,
        doc,
        text,
    )


async def restore(stores: Stores, paper_id: str) -> None:
    """Takes a paper out of the trash, first taking back what a merge gave away."""
    async with stores.papers.pool.acquire() as conn, conn.transaction():
        row = await conn.fetchrow(
            "select merged_into, merge from papers where id = $1 and deleted_at is not null for update", paper_id
        )
        if row is None:
            raise KeyError(paper_id)
        if row["merge"]:
            await _take_back(conn, paper_id, row["merged_into"], row["merge"])
        await conn.execute(
            "update papers set deleted_at = null, merged_into = null, merge = null where id = $1", paper_id
        )


async def _take_back(conn: Conn, paper_id: str, kept: str | None, record: dict[str, Any]) -> None:
    for a in record["annotations"]:
        await conn.execute(
            "update annotations set paper_id = $2, page = $3, bboxes = $4, node_id = $5 where id = $1",
            a["id"],
            paper_id,
            a["page"],
            a["bboxes"],
            a["node_id"],
        )
    for c in record.get("cards", []):
        await conn.execute("update cards set paper_id = $2, body = $3 where id = $1", c["id"], paper_id, c["body"])
    await conn.execute("update chats set paper_id = $2 where id = any($1)", record["chats"], paper_id)
    await conn.execute("update chat_messages set paper_id = $2 where chat_id = any($1)", record["chats"], paper_id)
    for message, citations in record["citations"].items():
        await conn.execute("update chat_messages set citations = $2 where id = $1", message, citations)

    keep = await conn.fetchrow("select * from papers where id = $1 for update", kept) if kept else None
    if keep is None:
        return
    # Only what the merge gave and the reader has not changed since.
    filled = [k for k, v in record["filled"].items() if keep[k] == v]
    values = {k: [x for x in keep[k] if x not in new] for k, new in record["added"].items() if new}
    cleared = "".join(f", {k} = {"'[]'" if k == 'authors' else 'null'}" for k in filled)
    sets = "".join(f", {k} = ${i + 2}" for i, k in enumerate(values))
    await conn.execute(f"update papers set updated_at = now(){cleared}{sets} where id = $1", kept, *values.values())
    if "arxiv_id" in filled:
        await conn.execute("update papers set arxiv_id = $2 where id = $1", paper_id, record["filled"]["arxiv_id"])

    if note := record["note"]:
        text = await conn.fetchval("select text from notes where paper_id = $1", kept)
        if text is None or text != note["text"]:
            return
        if note["before"] is None:
            await conn.execute("delete from notes where paper_id = $1", kept)
        else:
            await _set_note(conn, keep["id"], note["before"]["doc"], note["before"]["text"])

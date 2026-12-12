"""Postgres access for the library. PDFs live on disk under the data folder, everything else here."""

import json
import re
import shutil
from datetime import UTC, datetime
from importlib.resources import files
from pathlib import Path
from typing import Any
from uuid import uuid4

import asyncpg

from papergraph import (
    Annotation,
    AnnotationIn,
    AnnotationPatch,
    ChatCitation,
    ChatMessage,
    DocModel,
    Glossary,
    MapVersion,
    PaperGraph,
    PaperRecord,
    PaperStatus,
)
from paprish_api.folder_paths import ancestors, moved_path, within

type Pool = asyncpg.Pool[asyncpg.Record]

_PAPER_COLUMNS = """
  p.*,
  exists (select 1 from documents d where d.paper_id = p.id) as has_document,
  (select max(version) from graphs g where g.paper_id = p.id) as graph_version
"""
_EDITABLE = {
    "title",
    "authors",
    "year",
    "venue",
    "sha256",
    "status",
    "error",
    "page_count",
    "arxiv_id",
    "tags",
    "collections",
}


async def _init_connection(conn: asyncpg.Connection[asyncpg.Record]) -> None:
    await conn.set_type_codec("jsonb", encoder=json.dumps, decoder=json.loads, schema="pg_catalog")


async def connect(url: str) -> Pool:
    pool = await asyncpg.create_pool(url, min_size=1, max_size=8, init=_init_connection)
    async with pool.acquire() as conn:
        await conn.execute(files("paprish_api").joinpath("schema.sql").read_text(encoding="utf-8"))
    return pool


def new_id() -> str:
    return uuid4().hex[:12]


class Store:
    def __init__(self, pool: Pool, data_dir: Path) -> None:
        self.pool = pool
        self.data_dir = data_dir

    def pdf_path(self, paper_id: str) -> Path:
        return self.data_dir / "papers" / paper_id / "paper.pdf"

    def write_pdf(self, paper_id: str, data: bytes) -> None:
        path = self.pdf_path(paper_id)
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".part")
        tmp.write_bytes(data)
        tmp.replace(path)

    def _record(self, row: asyncpg.Record) -> PaperRecord:
        return PaperRecord(
            id=row["id"],
            title=row["title"],
            authors=row["authors"],
            year=row["year"],
            venue=row["venue"],
            arxiv_id=row["arxiv_id"],
            source=row["source"],
            tags=row["tags"],
            collections=row["collections"],
            status=PaperStatus(row["status"]),
            error=row["error"],
            page_count=row["page_count"],
            has_pdf=self.pdf_path(row["id"]).exists(),
            has_document=row["has_document"],
            graph_version=row["graph_version"],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
        )

    async def create_paper(
        self,
        *,
        title: str,
        source: str,
        status: PaperStatus,
        authors: list[str] | None = None,
        year: int | None = None,
        venue: str | None = None,
        arxiv_id: str | None = None,
        sha256: str | None = None,
        paper_id: str | None = None,
        zotero_key: str | None = None,
        tags: list[str] | None = None,
        collections: list[str] | None = None,
    ) -> PaperRecord:
        row = await self.pool.fetchrow(
            """insert into papers (id, title, authors, year, venue, arxiv_id, sha256, source, status,
                                   zotero_key, tags, collections)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning id""",
            paper_id or new_id(),
            title,
            authors or [],
            year,
            venue,
            arxiv_id,
            sha256,
            source,
            status.value,
            zotero_key,
            tags or [],
            collections or [],
        )
        assert row is not None
        return await self.require(row["id"])

    async def zotero_keys(self) -> set[str]:
        rows = await self.pool.fetch("select zotero_key from papers where zotero_key is not null")
        return {r["zotero_key"] for r in rows}

    async def get(self, paper_id: str) -> PaperRecord | None:
        row = await self.pool.fetchrow(f"select {_PAPER_COLUMNS} from papers p where p.id = $1", paper_id)
        return self._record(row) if row else None

    async def require(self, paper_id: str) -> PaperRecord:
        paper = await self.get(paper_id)
        if paper is None:
            raise KeyError(paper_id)
        return paper

    async def find(self, *, arxiv_id: str | None = None, sha256: str | None = None) -> PaperRecord | None:
        if arxiv_id:
            # The same paper is often pasted with and without a version suffix.
            row = await self.pool.fetchrow(
                f"select {_PAPER_COLUMNS} from papers p where regexp_replace(p.arxiv_id, 'v[0-9]+$', '') = $1",
                re.sub(r"v\d+$", "", arxiv_id),
            )
            if row:
                return self._record(row)
        if sha256:
            row = await self.pool.fetchrow(f"select {_PAPER_COLUMNS} from papers p where p.sha256 = $1", sha256)
            if row:
                return self._record(row)
        return None

    async def papers(self, query: str | None = None) -> list[PaperRecord]:
        if query:
            rows = await self.pool.fetch(
                f"""select {_PAPER_COLUMNS} from papers p
                    where p.title ilike $1 or p.authors::text ilike $1 or p.arxiv_id ilike $1
                    order by p.updated_at desc""",
                f"%{query}%",
            )
        else:
            rows = await self.pool.fetch(f"select {_PAPER_COLUMNS} from papers p order by p.updated_at desc")
        return [self._record(r) for r in rows]

    async def update(self, paper_id: str, **fields: Any) -> None:
        unknown = set(fields) - _EDITABLE
        if unknown:
            raise ValueError(f"cannot update {sorted(unknown)}")
        if not fields:
            return
        values = [f.value if isinstance(f, PaperStatus) else f for f in fields.values()]
        sets = ", ".join(f"{name} = ${i + 2}" for i, name in enumerate(fields))
        await self.pool.execute(f"update papers set {sets}, updated_at = now() where id = $1", paper_id, *values)

    async def folders(self) -> list[str]:
        """Every folder: kept ones, ones papers sit in, and all their parents."""
        kept = [r["path"] for r in await self.pool.fetch("select path from folders")]
        used = await self.pool.fetch("select distinct jsonb_array_elements_text(collections) as path from papers")
        return sorted({a for p in [*kept, *(r["path"] for r in used)] for a in ancestors(p)})

    async def add_folder(self, path: str) -> None:
        await self.pool.executemany(
            "insert into folders (path) values ($1) on conflict do nothing", [(a,) for a in ancestors(path)]
        )

    async def rename_folder(self, path: str, to: str) -> None:
        async with self.pool.acquire() as conn, conn.transaction():
            for row in await conn.fetch("select id, collections from papers"):
                moved = [moved_path(c, path, to) for c in row["collections"]]
                if moved != row["collections"]:
                    await conn.execute(
                        "update papers set collections = $2 where id = $1", row["id"], list(dict.fromkeys(moved))
                    )
            kept = [r["path"] for r in await conn.fetch("select path from folders")]
            await conn.execute("delete from folders where path = $1 or path like $2", path, f"{path} / %")
            await conn.executemany(
                "insert into folders (path) values ($1) on conflict do nothing",
                [(a,) for p in kept if within(p, path) for a in ancestors(moved_path(p, path, to))],
            )

    async def delete_folder(self, path: str) -> None:
        """Papers stay in the library; they only leave the folder and its subfolders."""
        async with self.pool.acquire() as conn, conn.transaction():
            for row in await conn.fetch("select id, collections from papers"):
                left = [c for c in row["collections"] if not within(c, path)]
                if left != row["collections"]:
                    await conn.execute("update papers set collections = $2 where id = $1", row["id"], left)
            await conn.execute("delete from folders where path = $1 or path like $2", path, f"{path} / %")

    async def delete(self, paper_id: str) -> None:
        await self.pool.execute("delete from papers where id = $1", paper_id)
        shutil.rmtree(self.pdf_path(paper_id).parent, ignore_errors=True)

    async def save_document(self, paper_id: str, doc: DocModel) -> None:
        await self.pool.execute(
            """insert into documents (paper_id, parser, doc) values ($1, $2, $3)
               on conflict (paper_id) do update set parser = excluded.parser, doc = excluded.doc, created_at = now()""",
            paper_id,
            doc.parser,
            doc.model_dump(mode="json"),
        )

    async def document(self, paper_id: str) -> DocModel | None:
        raw = await self.pool.fetchval("select doc from documents where paper_id = $1", paper_id)
        return DocModel.model_validate(raw) if raw is not None else None

    async def save_graph(self, paper_id: str, graph: PaperGraph, model: str | None) -> int:
        async with self.pool.acquire() as conn, conn.transaction():
            # Locking the paper row serialises version numbers; Postgres rejects `for update` on an aggregate.
            await conn.execute("select 1 from papers where id = $1 for update", paper_id)
            version: int = await conn.fetchval(
                "select coalesce(max(version), 0) + 1 from graphs where paper_id = $1", paper_id
            )
            await conn.execute(
                "insert into graphs (paper_id, version, graph, model) values ($1, $2, $3, $4)",
                paper_id,
                version,
                graph.model_dump(mode="json", exclude_none=True),
                model,
            )
            await conn.execute("update papers set updated_at = now() where id = $1", paper_id)
        return version

    async def graph(self, paper_id: str, version: int | None = None) -> dict[str, Any] | None:
        if version is None:
            raw = await self.pool.fetchval(
                "select graph from graphs where paper_id = $1 order by version desc limit 1", paper_id
            )
        else:
            raw = await self.pool.fetchval(
                "select graph from graphs where paper_id = $1 and version = $2", paper_id, version
            )
        return raw  # type: ignore[no-any-return]

    async def save_glossary(self, paper_id: str, glossary: Glossary) -> None:
        await self.pool.execute(
            """insert into glossaries (paper_id, glossary) values ($1, $2)
               on conflict (paper_id) do update set glossary = excluded.glossary, created_at = now()""",
            paper_id,
            glossary.model_dump(mode="json"),
        )

    async def glossary(self, paper_id: str) -> Glossary | None:
        raw = await self.pool.fetchval("select glossary from glossaries where paper_id = $1", paper_id)
        return Glossary.model_validate(raw) if raw is not None else None

    async def versions(self, paper_id: str) -> list[MapVersion]:
        rows = await self.pool.fetch(
            "select version, model, created_at from graphs where paper_id = $1 order by version desc", paper_id
        )
        return [MapVersion.model_validate(dict(r)) for r in rows]

    async def setting(self, key: str) -> str | None:
        value: str | None = await self.pool.fetchval("select value from settings where key = $1", key)
        return value

    async def put_setting(self, key: str, value: str) -> None:
        await self.pool.execute(
            "insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value",
            key,
            value,
        )

    async def delete_setting(self, key: str) -> None:
        await self.pool.execute("delete from settings where key = $1", key)

    def _annotation(self, row: asyncpg.Record) -> Annotation:
        return Annotation.model_validate(dict(row))

    async def annotations(self, paper_id: str) -> list[Annotation]:
        rows = await self.pool.fetch(
            "select * from annotations where paper_id = $1 order by page, created_at", paper_id
        )
        return [self._annotation(r) for r in rows]

    async def add_annotation(self, paper_id: str, data: AnnotationIn) -> Annotation:
        row = await self.pool.fetchrow(
            """insert into annotations (id, paper_id, kind, page, bboxes, quote, color, comment, node_id)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning *""",
            new_id(),
            paper_id,
            data.kind,
            data.page,
            [b.model_dump() for b in data.bboxes],
            data.quote,
            data.color,
            data.comment,
            data.node_id,
        )
        assert row is not None
        return self._annotation(row)

    async def patch_annotation(self, paper_id: str, ann_id: str, patch: AnnotationPatch) -> Annotation | None:
        # Only node_id may be cleared with null; colour and comment are required columns.
        fields = {k: v for k, v in patch.model_dump(exclude_unset=True).items() if v is not None or k == "node_id"}
        if not fields:
            row = await self.pool.fetchrow(
                "select * from annotations where id = $1 and paper_id = $2", ann_id, paper_id
            )
        else:
            sets = ", ".join(f"{k} = ${i + 3}" for i, k in enumerate(fields))
            row = await self.pool.fetchrow(
                f"update annotations set {sets}, updated_at = $2 where id = $1 and paper_id = ${len(fields) + 3} "
                "returning *",
                ann_id,
                datetime.now(UTC),
                *fields.values(),
                paper_id,
            )
        return self._annotation(row) if row else None

    async def delete_annotation(self, paper_id: str, ann_id: str) -> bool:
        result: str = await self.pool.execute(
            "delete from annotations where id = $1 and paper_id = $2", ann_id, paper_id
        )
        return result.endswith(" 1")

    async def chat(self, paper_id: str) -> list[ChatMessage]:
        rows = await self.pool.fetch("select * from chat_messages where paper_id = $1 order by created_at", paper_id)
        return [ChatMessage.model_validate(dict(r)) for r in rows]

    async def add_chat(
        self,
        paper_id: str,
        role: str,
        content: str,
        *,
        context: str | None = None,
        citations: list[ChatCitation] | None = None,
        model: str | None = None,
        thinking: str | None = None,
    ) -> ChatMessage:
        row = await self.pool.fetchrow(
            """insert into chat_messages (id, paper_id, role, content, context, citations, model, thinking)
               values ($1, $2, $3, $4, $5, $6, $7, $8) returning *""",
            new_id(),
            paper_id,
            role,
            content,
            context,
            [c.model_dump() for c in citations or []],
            model,
            thinking,
        )
        assert row is not None
        return ChatMessage.model_validate(dict(row))

    async def delete_chat(self, paper_id: str, message_id: str) -> None:
        await self.pool.execute("delete from chat_messages where id = $1 and paper_id = $2", message_id, paper_id)

    async def clear_chat(self, paper_id: str) -> None:
        await self.pool.execute("delete from chat_messages where paper_id = $1", paper_id)

    async def view_state(self, paper_id: str, view: str) -> dict[str, Any] | None:
        raw = await self.pool.fetchval(
            "select state from view_states where paper_id = $1 and view = $2", paper_id, view
        )
        return raw  # type: ignore[no-any-return]

    async def put_view_state(self, paper_id: str, view: str, state: dict[str, Any]) -> None:
        await self.pool.execute(
            """insert into view_states (paper_id, view, state) values ($1, $2, $3)
               on conflict (paper_id, view) do update set state = excluded.state, updated_at = now()""",
            paper_id,
            view,
            state,
        )

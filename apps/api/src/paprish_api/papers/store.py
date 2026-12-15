"""Papers, their PDFs on disk under the data folder, and what is read from them: the document and its terms."""

import re
import shutil
from collections.abc import Mapping
from pathlib import Path
from typing import Any

import asyncpg

from papergraph import DocModel, Glossary, PaperRecord, PaperStatus
from paprish_api.db import Pool, new_id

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
    "doi",
    "abstract",
    "tags",
    "collections",
}


class PaperStore:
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
            doi=row["doi"],
            abstract=row["abstract"],
            kind=row["kind"],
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
            deleted_at=row["deleted_at"],
            merged_into=row["merged_into"],
        )

    async def create(
        self,
        *,
        title: str,
        source: str,
        status: PaperStatus,
        authors: list[str] | None = None,
        year: int | None = None,
        venue: str | None = None,
        arxiv_id: str | None = None,
        doi: str | None = None,
        abstract: str | None = None,
        sha256: str | None = None,
        paper_id: str | None = None,
        zotero_key: str | None = None,
        tags: list[str] | None = None,
        collections: list[str] | None = None,
        kind: str | None = None,
    ) -> PaperRecord:
        row = await self.pool.fetchrow(
            """insert into papers (id, title, authors, year, venue, arxiv_id, sha256, source, status,
                                   zotero_key, tags, collections, doi, abstract, kind)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) returning id""",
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
            doi,
            abstract,
            kind,
        )
        assert row is not None
        return await self.require(row["id"])

    async def fill_kinds(self, kinds: Mapping[str, str]) -> None:
        """Gives papers imported before kinds were kept, by Zotero key, the type Zotero has for them."""
        await self.pool.executemany(
            "update papers set kind = $2 where zotero_key = $1 and kind is null", list(kinds.items())
        )

    async def zotero_keys(self) -> set[str]:
        """Trashed papers' too, so an import does not bring back what was deleted."""
        rows = await self.pool.fetch("select zotero_key from papers where zotero_key is not null")
        return {r["zotero_key"] for r in rows}

    async def get(self, paper_id: str, *, trashed: bool = False) -> PaperRecord | None:
        """A paper of the library, or with `trashed` one in the trash."""
        row = await self.pool.fetchrow(
            f"select {_PAPER_COLUMNS} from papers p where p.id = $1 and (p.deleted_at is not null) = $2",
            paper_id,
            trashed,
        )
        return self._record(row) if row else None

    async def require(self, paper_id: str) -> PaperRecord:
        paper = await self.get(paper_id)
        if paper is None:
            raise KeyError(paper_id)
        return paper

    async def find(self, *, arxiv_id: str | None = None, sha256: str | None = None) -> PaperRecord | None:
        """The paper holding this unique id or file, in the trash too; for a merged copy, the one it went into."""
        row = None
        if arxiv_id:
            # The same paper is often pasted with and without a version suffix.
            row = await self.pool.fetchrow(
                f"""select {_PAPER_COLUMNS} from papers p where regexp_replace(p.arxiv_id, 'v[0-9]+$', '') = $1
                    order by p.deleted_at nulls first""",
                re.sub(r"v\d+$", "", arxiv_id),
            )
        if row is None and sha256:
            row = await self.pool.fetchrow(f"select {_PAPER_COLUMNS} from papers p where p.sha256 = $1", sha256)
        while row is not None and row["merged_into"]:
            row = await self.pool.fetchrow(f"select {_PAPER_COLUMNS} from papers p where p.id = $1", row["merged_into"])
        return self._record(row) if row else None

    async def search(self, query: str | None = None) -> list[PaperRecord]:
        if query:
            rows = await self.pool.fetch(
                f"""select {_PAPER_COLUMNS} from papers p
                    where p.deleted_at is null
                      and (p.title ilike $1 or p.authors::text ilike $1 or p.arxiv_id ilike $1)
                    order by p.updated_at desc""",
                f"%{query}%",
            )
        else:
            rows = await self.pool.fetch(
                f"select {_PAPER_COLUMNS} from papers p where p.deleted_at is null order by p.updated_at desc"
            )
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

    async def trash(self, paper_id: str) -> None:
        await self.pool.execute("update papers set deleted_at = now() where id = $1", paper_id)

    async def trashed(self) -> list[PaperRecord]:
        rows = await self.pool.fetch(
            f"select {_PAPER_COLUMNS} from papers p where p.deleted_at is not null order by p.deleted_at desc, p.id"
        )
        return [self._record(r) for r in rows]

    async def purge(self, paper_id: str) -> None:
        """Deletes a trashed paper for good; a merged copy first leaves the kept one its reading time and Zotero key."""
        async with self.pool.acquire() as conn, conn.transaction():
            row = await conn.fetchrow(
                "select merged_into, zotero_key from papers where id = $1 and deleted_at is not null for update",
                paper_id,
            )
            if row is None:
                return
            kept = row["merged_into"]
            if kept:
                await conn.execute(
                    """insert into reading_time (paper_id, day, page, seconds)
                       select $2, day, page, seconds from reading_time where paper_id = $1
                       on conflict (paper_id, day, page)
                       do update set seconds = reading_time.seconds + excluded.seconds""",
                    paper_id,
                    kept,
                )
                await conn.execute("update papers set merged_into = $2 where merged_into = $1", paper_id, kept)
            await conn.execute("delete from papers where id = $1", paper_id)
            if kept and row["zotero_key"]:
                await conn.execute(
                    "update papers set zotero_key = $2 where id = $1 and zotero_key is null", kept, row["zotero_key"]
                )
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

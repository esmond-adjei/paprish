"""Papers, their PDFs on disk under the data folder, and what is read from them: the document and its terms."""

import re
import shutil
from collections.abc import Mapping
from pathlib import Path
from typing import Any

from sqlalchemy import RowMapping, Text, bindparam, cast, delete, exists, func, insert, literal, or_, select, update

from papergraph import DocModel, Glossary, PaperRecord, PaperStatus
from paprish_api.db import Database, new_id, utcnow
from paprish_api.tables import documents, glossaries, graphs, papers, reading_time

_p = papers.c
_PAPERS = select(
    papers,
    exists().where(documents.c.paper_id == _p.id).label("has_document"),
    select(func.max(graphs.c.version)).where(graphs.c.paper_id == _p.id).scalar_subquery().label("graph_version"),
)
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
    def __init__(self, db: Database, data_dir: Path) -> None:
        self.db = db
        self.data_dir = data_dir

    def pdf_path(self, paper_id: str) -> Path:
        return self.data_dir / "papers" / paper_id / "paper.pdf"

    def write_pdf(self, paper_id: str, data: bytes) -> None:
        path = self.pdf_path(paper_id)
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".part")
        tmp.write_bytes(data)
        tmp.replace(path)

    def _record(self, row: RowMapping) -> PaperRecord:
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
        paper_id = paper_id or new_id()
        await self.db.run(
            insert(papers).values(
                id=paper_id,
                title=title,
                authors=authors or [],
                year=year,
                venue=venue,
                arxiv_id=arxiv_id,
                sha256=sha256,
                source=source,
                status=status.value,
                zotero_key=zotero_key,
                tags=tags or [],
                collections=collections or [],
                doi=doi,
                abstract=abstract,
                kind=kind,
            )
        )
        return await self.require(paper_id)

    async def fill_kinds(self, kinds: Mapping[str, str]) -> None:
        """Gives papers imported before kinds were kept, by Zotero key, the type Zotero has for them."""
        stmt = update(papers).where(_p.zotero_key == bindparam("key"), _p.kind.is_(None)).values(kind=bindparam("to"))
        await self.db.run(stmt, [{"key": k, "to": v} for k, v in kinds.items()])

    async def zotero_keys(self) -> set[str]:
        """Trashed papers' too, so an import does not bring back what was deleted."""
        rows = await self.db.all(select(_p.zotero_key).where(_p.zotero_key.isnot(None)))
        return {r["zotero_key"] for r in rows}

    async def get(self, paper_id: str, *, trashed: bool = False) -> PaperRecord | None:
        """A paper of the library, or with `trashed` one in the trash."""
        row = await self.db.one(
            _PAPERS.where(_p.id == paper_id, _p.deleted_at.isnot(None) if trashed else _p.deleted_at.is_(None))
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
            bare = _unversioned(arxiv_id)
            rows = await self.db.all(
                _PAPERS.where(or_(_p.arxiv_id == bare, _p.arxiv_id.startswith(f"{bare}v", autoescape=True))).order_by(
                    _p.deleted_at.nulls_first()
                )
            )
            row = next((r for r in rows if _unversioned(r["arxiv_id"]) == bare), None)
        if row is None and sha256:
            row = await self.db.one(_PAPERS.where(_p.sha256 == sha256))
        while row is not None and row["merged_into"]:
            row = await self.db.one(_PAPERS.where(_p.id == row["merged_into"]))
        return self._record(row) if row else None

    async def search(self, query: str | None = None) -> list[PaperRecord]:
        stmt = _PAPERS.where(_p.deleted_at.is_(None)).order_by(_p.updated_at.desc())
        if query:
            like = f"%{query}%"
            stmt = stmt.where(or_(_p.title.ilike(like), cast(_p.authors, Text).ilike(like), _p.arxiv_id.ilike(like)))
        return [self._record(r) for r in await self.db.all(stmt)]

    async def update(self, paper_id: str, **fields: Any) -> None:
        unknown = set(fields) - _EDITABLE
        if unknown:
            raise ValueError(f"cannot update {sorted(unknown)}")
        if not fields:
            return
        values = {k: v.value if isinstance(v, PaperStatus) else v for k, v in fields.items()}
        await self.db.run(update(papers).where(_p.id == paper_id).values(**values, updated_at=utcnow()))

    async def retitle(self, paper_id: str, was: str, title: str) -> None:
        """Gives the paper the title found for it, unless the reader has renamed it from `was` meanwhile."""
        stmt = update(papers).where(_p.id == paper_id, _p.title == was)
        await self.db.run(stmt.values(title=title, updated_at=utcnow()))

    async def trash(self, paper_id: str) -> None:
        await self.db.run(update(papers).where(_p.id == paper_id).values(deleted_at=utcnow()))

    async def trashed(self) -> list[PaperRecord]:
        rows = await self.db.all(_PAPERS.where(_p.deleted_at.isnot(None)).order_by(_p.deleted_at.desc(), _p.id))
        return [self._record(r) for r in rows]

    async def purge(self, paper_id: str) -> None:
        """Deletes a trashed paper for good; a merged copy first leaves the kept one its reading time and Zotero key."""
        async with self.db.begin() as conn:
            found = await conn.execute(
                select(_p.merged_into, _p.zotero_key)
                .where(_p.id == paper_id, _p.deleted_at.isnot(None))
                .with_for_update()
            )
            row = found.mappings().first()
            if row is None:
                return
            kept = row["merged_into"]
            if kept:
                r = reading_time.c
                moved = self.db.insert(reading_time).from_select(
                    ["paper_id", "day", "page", "seconds"],
                    select(literal(kept), r.day, r.page, r.seconds).where(r.paper_id == paper_id),
                )
                await conn.execute(
                    moved.on_conflict_do_update(
                        index_elements=["paper_id", "day", "page"], set_={"seconds": r.seconds + moved.excluded.seconds}
                    )
                )
                await conn.execute(update(papers).where(_p.merged_into == paper_id).values(merged_into=kept))
            await conn.execute(delete(papers).where(_p.id == paper_id))
            if kept and row["zotero_key"]:
                await conn.execute(
                    update(papers).where(_p.id == kept, _p.zotero_key.is_(None)).values(zotero_key=row["zotero_key"])
                )
        shutil.rmtree(self.pdf_path(paper_id).parent, ignore_errors=True)

    async def save_document(self, paper_id: str, doc: DocModel) -> None:
        changed = {"parser": doc.parser, "doc": doc.model_dump(mode="json"), "created_at": utcnow()}
        stmt = self.db.insert(documents).values(paper_id=paper_id, **changed)
        await self.db.run(stmt.on_conflict_do_update(index_elements=["paper_id"], set_=changed))

    async def document(self, paper_id: str) -> DocModel | None:
        raw = await self.db.value(select(documents.c.doc).where(documents.c.paper_id == paper_id))
        return DocModel.model_validate(raw) if raw is not None else None

    async def document_json(self, paper_id: str) -> bytes | None:
        """The document as the API sends it, built from the stored text in one pass."""
        raw = await self.db.value(select(cast(documents.c.doc, Text)).where(documents.c.paper_id == paper_id))
        return DocModel.model_validate_json(raw).model_dump_json().encode() if raw is not None else None

    async def save_glossary(self, paper_id: str, glossary: Glossary) -> None:
        changed = {"glossary": glossary.model_dump(mode="json"), "created_at": utcnow()}
        stmt = self.db.insert(glossaries).values(paper_id=paper_id, **changed)
        await self.db.run(stmt.on_conflict_do_update(index_elements=["paper_id"], set_=changed))

    async def glossary(self, paper_id: str) -> Glossary | None:
        raw = await self.db.value(select(glossaries.c.glossary).where(glossaries.c.paper_id == paper_id))
        return Glossary.model_validate(raw) if raw is not None else None


def _unversioned(arxiv_id: str) -> str:
    return re.sub(r"v\d+$", "", arxiv_id)

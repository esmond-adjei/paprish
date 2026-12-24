"""Sentence vectors: made for each paper in the background, and searched by meaning."""

import asyncio
from collections.abc import Callable
from pathlib import Path

import structlog

from paprish_api.stores import Stores
from paprish_llm import LLMError, ModelSelector
from paprish_pipeline import meaning
from paprish_pipeline.library import Paper
from paprish_pipeline.meaning import Vectors

log = structlog.get_logger()

# Seconds a library question waits for its own vector; a cold embedding model takes longer, and keywords answer then.
QUESTION_WAIT = 10


class SentenceVectors:
    def __init__(self, stores: Stores, selector: Callable[[], ModelSelector], folder: Path) -> None:
        self.stores = stores
        self.selector = selector
        self.folder = folder
        self._embedding: dict[str, asyncio.Task[bool]] = {}
        self._backfill: asyncio.Task[None] | None = None

    def path(self, paper_id: str) -> Path:
        return self.folder / f"{paper_id}.npz"

    def embed(self, paper_id: str) -> asyncio.Task[bool]:
        """Embeds a paper's sentences in the background, once; False when the model fails, and keywords do."""
        task = self._embedding.get(paper_id)
        if task is None:
            task = asyncio.create_task(self._embed(paper_id))
            self._embedding[paper_id] = task
            task.add_done_callback(lambda _: self._embedding.pop(paper_id, None))
        return task

    async def _embed(self, paper_id: str) -> bool:
        path = self.path(paper_id)
        if await asyncio.to_thread(meaning.load, path, self.selector().embedding_model) is not None:
            return True
        doc = await self.stores.papers.document(paper_id)
        if doc is None or not doc.sentences:
            return True
        try:
            made = await meaning.embed_document(doc, self.selector())
        except LLMError as exc:
            log.info("no sentence vectors", paper_id=paper_id, reason=str(exc))
            return False
        await asyncio.to_thread(meaning.save, path, made)
        return True

    def embed_missing(self) -> None:
        """Gives every read paper its sentence vectors in the background, one paper at a time."""
        self._backfill = asyncio.create_task(self._embed_missing())

    async def _embed_missing(self) -> None:
        for p in await self.stores.papers.search():
            if p.has_document and not await self.embed(p.id):
                # The embedding server is down or refuses; trying the rest now would only fail too.
                return

    async def nearest(self, papers: list[Paper], question: str) -> list[tuple[str, str]] | None:
        """Sentences nearest the question in meaning, or None when vectors or the server are missing."""
        found: dict[str, Vectors] = {}
        for p in papers:
            v = await asyncio.to_thread(meaning.load, self.path(p.id), self.selector().embedding_model)
            if v is not None:
                found[p.id] = v
        if not found:
            return None
        try:
            q = await asyncio.wait_for(meaning.embed_question(question, self.selector()), QUESTION_WAIT)
        except (LLMError, TimeoutError) as exc:
            log.info("question not embedded", reason=str(exc))
            return None
        return meaning.nearest(q, found)

    def shutdown(self) -> None:
        for task in [*self._embedding.values(), *([self._backfill] if self._backfill else [])]:
            task.cancel()

"""Notebooks and highlights found by word and by meaning."""

import asyncio
import contextlib
import hashlib
from collections import OrderedDict
from dataclasses import dataclass
from typing import Any

import numpy as np
import structlog

from papergraph import Annotation, Note, NoteHit
from paprish_llm import LLMError, ModelSelector
from paprish_pipeline import meaning
from paprish_pipeline.library import bm25, fuse, terms

log = structlog.get_logger()

TOP = 40
# Seconds a search waits for vectors; keywords answer alone after that, and the vectors arrive for the next search.
WAIT = 10
KEEP = 20_000
INLINE = frozenset(("paragraph", "heading", "codeBlock"))


@dataclass(frozen=True)
class Passage:
    key: str
    hit: NoteHit


def plain(node: dict[str, Any]) -> str:
    """A document node's text, with quotes and formulas as their source."""
    if "text" in node:
        return str(node["text"])
    attrs = node.get("attrs") or {}
    own = [str(attrs[k]) for k in ("quote", "latex") if attrs.get(k)]
    kids = [plain(k) for k in node.get("content") or []]
    return ("" if node.get("type") in INLINE else " ").join(own + [k for k in kids if k])


def passages(notes: list[Note], annotations: list[Annotation]) -> list[Passage]:
    found = []
    for n in notes:
        if not n.paper_id:
            continue
        for i, node in enumerate(n.doc.get("content") or []):
            if len(text := plain(node).strip()) >= 3:
                hit = NoteHit(paper_id=n.paper_id, kind="notebook", block=i, annotation_id=None, text=text)
                found.append(Passage(f"n:{n.id}:{i}", hit))
    for a in annotations:
        text = "\n".join(t for t in (a.quote, a.comment) if t)
        if text.strip():
            hit = NoteHit(paper_id=a.paper_id, kind="highlight", block=None, annotation_id=a.id, text=text)
            found.append(Passage(f"a:{a.id}", hit))
    return found


class Vectors:
    """Passage vectors by model and text, kept in memory: notes change too often to be worth a file."""

    def __init__(self) -> None:
        self.kept: OrderedDict[str, np.ndarray] = OrderedDict()
        self.filling: asyncio.Task[None] | None = None

    @staticmethod
    def key(model: str, text: str) -> str:
        return hashlib.sha1(f"{model}\0{text}".encode()).hexdigest()

    async def _fill(self, model: str, texts: list[str], selector: ModelSelector) -> None:
        for i in range(0, len(texts), meaning.BATCH):
            batch = texts[i : i + meaning.BATCH]
            for text, row in zip(batch, meaning.unit(await selector.embed(batch)), strict=True):
                self.kept[self.key(model, text)] = row
        while len(self.kept) > KEEP:
            self.kept.popitem(last=False)

    async def get(self, texts: list[str], selector: ModelSelector) -> list[np.ndarray | None]:
        model = selector.embedding_model or ""
        missing = list(dict.fromkeys(t for t in texts if self.key(model, t) not in self.kept))
        if missing and (self.filling is None or self.filling.done()):
            self.filling = asyncio.create_task(self._fill(model, missing, selector))
        if self.filling and not self.filling.done():
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(asyncio.shield(self.filling), WAIT)
        return [self.kept.get(self.key(model, t)) for t in texts]


async def _by_meaning(query: str, found: list[Passage], selector: ModelSelector, vectors: Vectors) -> list[str]:
    if not selector.embedding_model or not found:
        return []
    try:
        q = await asyncio.wait_for(meaning.embed_question(query, selector), WAIT)
        rows = await vectors.get([p.hit.text for p in found], selector)
    except (LLMError, TimeoutError) as exc:
        log.info("notes searched by keyword only", reason=str(exc))
        return []
    scored = [(float(r @ q), p.key) for r, p in zip(rows, found, strict=True) if r is not None and r.shape == q.shape]
    return [k for s, k in sorted(scored, reverse=True) if s >= meaning.FLOOR]


async def search(
    query: str, notes: list[Note], annotations: list[Annotation], selector: ModelSelector, vectors: Vectors
) -> list[NoteHit]:
    found = passages(notes, annotations)
    scores, _ = bm25([terms(p.hit.text) for p in found], set(terms(query)))
    by_word = [found[i].key for i in sorted(range(len(found)), key=lambda i: -scores[i]) if scores[i] > 0]
    # Plain substring matches keep find-as-you-type working on part of a word, which BM25 can't match.
    by_text = [p.key for p in found if query.strip().lower() in p.hit.text.lower()]
    by_key = {p.key: p.hit for p in found}
    ranked = fuse(by_word, await _by_meaning(query, found, selector, vectors), by_text)
    return [by_key[k] for k in ranked[:TOP]]

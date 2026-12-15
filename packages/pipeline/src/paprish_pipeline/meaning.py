"""Sentences found by meaning: one unit vector per sentence, kept on disk beside each paper."""

from dataclasses import dataclass
from pathlib import Path

import numpy as np

from papergraph import DocModel
from paprish_llm import ModelSelector

BATCH = 64
NEAREST = 30
# Measured on qwen3-embedding: answering sentences score 0.5 to 0.65, an unrelated question under 0.3.
FLOOR = 0.4
# Qwen3's embedding models match better when a query, and only a query, says what it is for.
QUERY = "Instruct: Given a question about research papers, find the sentences that answer it\nQuery: "


@dataclass
class Vectors:
    model: str
    ids: list[str]
    matrix: np.ndarray


def _unit(rows: list[list[float]]) -> np.ndarray:
    m = np.asarray(rows, dtype=np.float32)
    return m / np.maximum(np.linalg.norm(m, axis=1, keepdims=True), 1e-9)


async def embed_document(doc: DocModel, selector: ModelSelector) -> Vectors:
    texts = [s.text for s in doc.sentences]
    rows: list[list[float]] = []
    for i in range(0, len(texts), BATCH):
        rows += await selector.embed(texts[i : i + BATCH])
    return Vectors(selector.embedding_model or "", [s.id for s in doc.sentences], _unit(rows))


async def embed_question(question: str, selector: ModelSelector) -> np.ndarray:
    row: np.ndarray = _unit(await selector.embed([QUERY + question]))[0]
    return row


def save(path: Path, v: Vectors) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp.npz")
    np.savez(tmp, ids=np.array(v.ids), matrix=v.matrix, model=np.array(v.model))
    tmp.replace(path)


def load(path: Path, model: str | None) -> Vectors | None:
    """None when missing, unreadable, or made by another model."""
    try:
        with np.load(path, allow_pickle=False) as f:
            v = Vectors(str(f["model"]), [str(i) for i in f["ids"]], f["matrix"])
    except OSError, KeyError, ValueError:
        return None
    return v if v.model == model else None


def nearest(question: np.ndarray, vectors: dict[str, Vectors], top: int = NEAREST) -> list[tuple[str, str]]:
    """The closest sentences across papers, as (paper_id, sentence_id), closest first."""
    hits: list[tuple[float, str, str]] = []
    for pid, v in vectors.items():
        if v.matrix.shape[1] != question.shape[0]:
            continue
        scores = v.matrix @ question
        for i in np.argsort(-scores)[:top]:
            if scores[i] >= FLOOR:
                hits.append((float(scores[i]), pid, v.ids[i]))
    hits.sort(key=lambda h: -h[0])
    return [(pid, sid) for _, pid, sid in hits[:top]]

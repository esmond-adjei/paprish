"""Questions across the library: passages found by keyword search, citations copied from the documents by code."""

import math
import re
from collections import Counter
from collections.abc import AsyncIterator
from dataclasses import dataclass

from papergraph import DocModel, LibraryCitation, Sentence
from paprish_llm import ChatRequest, ChatTurn, ModelSelector, Stage, Thought
from paprish_pipeline.extract.spans import single_markers
from paprish_pipeline.prompts import prompt

WORD = re.compile(r"[a-z0-9]+")
STOP = frozenset(
    (
        "a",
        "an",
        "and",
        "are",
        "as",
        "at",
        "be",
        "by",
        "can",
        "do",
        "does",
        "for",
        "from",
        "has",
        "have",
        "how",
        "in",
        "is",
        "it",
        "its",
        "of",
        "on",
        "or",
        "that",
        "the",
        "their",
        "them",
        "they",
        "this",
        "to",
        "was",
        "were",
        "what",
        "when",
        "where",
        "which",
        "who",
        "why",
        "will",
        "with",
        "about",
        "any",
        "all",
        "also",
        "into",
        "than",
        "these",
        "those",
        "use",
        "used",
        "using",
        "paper",
        "papers",
        "my",
        "library",
    )
)
MARKER = re.compile(r"\s*\[(\d+):(s\d{4})\]")
TOP = 30
MAX_PAPERS = 8
# BM25's usual constants, and reciprocal rank fusion's.
K1, B = 1.2, 0.75
RRF = 60


def terms(text: str) -> list[str]:
    words = (w for w in WORD.findall(text.lower()) if w not in STOP and len(w) > 1)
    return [w[:-1] if len(w) > 3 and w.endswith("s") and not w.endswith("ss") else w for w in words]


@dataclass
class Paper:
    id: str
    title: str
    doc: DocModel


@dataclass
class Passages:
    """What the model reads: each paper's matching sentences with their neighbours, under a short number."""

    papers: list[tuple[Paper, list[Sentence]]]

    def render(self) -> str:
        blocks = []
        for n, (paper, sentences) in enumerate(self.papers, 1):
            lines = [f"PAPER {n}: {paper.title}"]
            last = -2
            order = {s.id: i for i, s in enumerate(paper.doc.sentences)}
            for s in sentences:
                if order[s.id] != last + 1 and last >= 0:
                    lines.append("...")
                lines.append(f"[{n}:{s.id}] {s.text}")
                last = order[s.id]
            blocks.append("\n".join(lines))
        return "\n\n".join(blocks) + "\n"


def rank(
    papers: list[Paper], question: str, top: int, meaning: list[tuple[str, str]] | None = None
) -> list[tuple[float, Paper, int]]:
    """The best sentences as (score, paper, index): title-boosted BM25 fused with the nearest in meaning."""
    by_keyword = _bm25(papers, question)
    if not meaning:
        return by_keyword[:top]
    where = {(p.id, s.id): (p, i) for p in papers for i, s in enumerate(p.doc.sentences)}
    fused: dict[tuple[str, int], tuple[float, Paper, int]] = {}
    for ranked in (by_keyword, [(0.0, *where[h]) for h in meaning if h in where]):
        for place, (_, p, i) in enumerate(ranked):
            score = fused.get((p.id, i), (0.0, p, i))[0] + 1 / (RRF + place)
            fused[p.id, i] = (score, p, i)
    return sorted(fused.values(), key=lambda r: -r[0])[:top]


def bm25(texts: list[list[str]], wanted: set[str]) -> tuple[list[float], dict[str, float]]:
    """Okapi BM25 of each tokenised text for the wanted terms, and each term's idf."""
    if not wanted or not texts:
        return [0.0] * len(texts), {}
    df: Counter[str] = Counter()
    for words in texts:
        df.update(set(words) & wanted)
    n = len(texts)
    avg = sum(len(w) for w in texts) / n or 1
    idf = {t: math.log(1 + (n - df[t] + 0.5) / (df[t] + 0.5)) for t in wanted}

    def score(words: list[str]) -> float:
        tf = Counter(w for w in words if w in wanted)
        return sum(idf[t] * f * (K1 + 1) / (f + K1 * (1 - B + B * len(words) / avg)) for t, f in tf.items())

    return [score(w) for w in texts], idf


def fuse(*rankings: list[str]) -> list[str]:
    """Reciprocal rank fusion of ranked keys, best first."""
    fused: dict[str, float] = {}
    for ranked in rankings:
        for place, key in enumerate(ranked):
            fused[key] = fused.get(key, 0.0) + 1 / (RRF + place)
    return sorted(fused, key=lambda k: -fused[k])


def _bm25(papers: list[Paper], question: str) -> list[tuple[float, Paper, int]]:
    wanted = set(terms(question))
    rows = [(p, i, terms(s.text)) for p in papers for i, s in enumerate(p.doc.sentences)]
    scores, idf = bm25([w for _, _, w in rows], wanted)
    title_terms = {p.id: set(terms(p.title)) for p in papers}
    scored = sorted(
        (
            (sc + 0.2 * sum(idf[t] for t in wanted & title_terms[p.id]) if sc else 0.0, p, i)
            for sc, (p, i, _) in zip(scores, rows, strict=True)
        ),
        key=lambda r: -r[0],
    )
    return [(sc, p, i) for sc, p, i in scored if sc > 0]


def search(
    papers: list[Paper], question: str, top: int = TOP, meaning: list[tuple[str, str]] | None = None
) -> Passages:
    """The best sentences across the papers, each with its neighbours."""
    best = rank(papers, question, top, meaning)
    by_paper: dict[str, tuple[float, Paper, set[int]]] = {}
    for sc, p, i in best:
        top_score, _, picked = by_paper.get(p.id, (sc, p, set()))
        picked.update(j for j in (i - 1, i, i + 1) if 0 <= j < len(p.doc.sentences))
        by_paper[p.id] = (max(top_score, sc), p, picked)
    ranked = sorted(by_paper.values(), key=lambda r: -r[0])[:MAX_PAPERS]
    return Passages([(p, [p.doc.sentences[i] for i in sorted(picked)]) for _, p, picked in ranked])


def clean(answer: str, passages: Passages) -> str:
    """Rewrites [2:s0042] as [paper_id:s0042]; drops markers for papers or sentences the model was not given."""
    given = {(str(n), s.id): paper.id for n, (paper, ss) in enumerate(passages.papers, 1) for s in ss}

    def swap(m: re.Match[str]) -> str:
        pid = given.get((m.group(1), m.group(2)))
        return f" [{pid}:{m.group(2)}]" if pid else ""

    return MARKER.sub(swap, single_markers(answer)).strip()


def citations(answer: str, papers: list[Paper]) -> list[LibraryCitation]:
    """Every [paper_id:sentence_id] in a cleaned answer, in order of first mention."""
    by_id = {p.id: p for p in papers}
    out: dict[tuple[str, str], LibraryCitation] = {}
    for pid, sid in re.findall(r"\[([0-9a-z_-]+):(s\d{4})\]", answer):
        p = by_id.get(pid)
        s = next((x for x in p.doc.sentences if x.id == sid), None) if p else None
        if p and s and (pid, sid) not in out:
            out[pid, sid] = LibraryCitation(
                paper_id=pid, title=p.title, sentence_id=sid, quote=s.text, page=s.page, bboxes=list(s.bboxes)
            )
    return list(out.values())


def ask(passages: Passages, question: str, selector: ModelSelector) -> tuple[str, AsyncIterator[str | Thought]]:
    """The model that will answer, and its answer as it is written."""
    provider, spec = selector.for_stage(Stage.CHAT)
    request = ChatRequest(turns=[ChatTurn("user", question)], document=passages.render(), system=prompt("library"))
    return str(spec.ref), provider.chat(request, spec)

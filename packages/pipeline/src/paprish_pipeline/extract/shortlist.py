"""Ranks a part's sentences by code, so the section pass can read a shortlist instead of the whole paper."""

import math
import re
from collections import Counter

from papergraph import DocModel, Sentence
from paprish_pipeline.extract.render import Part
from paprish_pipeline.rules.text import Idf, content

CUE = re.compile(
    r"\b(we (propose|present|introduce|show|find|found|demonstrate|observe|achieve|obtain|report|define|argue)"
    r"|our (method|approach|model|system|framework|results?|contributions?)|in this (paper|work)"
    r"|outperform\w*|improv\w*|achiev\w*|reduc\w*|speed-?up|significant\w*|state[- ]of[- ]the[- ]art"
    r"|in contrast|however|limitation\w*|drawback\w*|trade-?offs?|fails?\b|future work|open problem"
    r"|is defined as|refers to|contribut\w*|key idea|main idea|novel)\b",
    re.IGNORECASE,
)
MEASURE = re.compile(r"\d(?:[\d,.]*\d)?\s*(%|\u00d7|x\b|ms\b|s\b|sec|gb|mb|db\b|fps|bleu|points?|times)", re.IGNORECASE)
COMPARE = re.compile(r"\b(than|compared (to|with)|vs\.?|versus|relative to|baseline|over the)\b", re.IGNORECASE)
FIGURE = re.compile(r"\b(fig(ure)?\.?|table)\s*\d+", re.IGNORECASE)

KEEP = 0.4
LEAST = 8
NEIGHBOURS = 0


def textrank(texts: list[str], idf: Idf, rounds: int = 30, damping: float = 0.85) -> list[float]:
    """Centrality of each sentence among the others, by tf-idf cosine similarity."""
    vectors = []
    for t in texts:
        counts = Counter(content(t))
        v = {w: c * idf(w) for w, c in counts.items()}
        norm = math.sqrt(sum(x * x for x in v.values())) or 1.0
        vectors.append({w: x / norm for w, x in v.items()})
    n = len(vectors)
    if n < 2:
        return [1.0] * n
    weights = [[0.0] * n for _ in range(n)]
    for i in range(n):
        for j in range(i + 1, n):
            a, b = vectors[i], vectors[j]
            sim = sum(x * b[w] for w, x in a.items() if w in b)
            weights[i][j] = weights[j][i] = sim
    out_sum = [sum(row) or 1.0 for row in weights]
    rank = [1.0 / n] * n
    for _ in range(rounds):
        rank = [
            (1 - damping) / n + damping * sum(weights[j][i] / out_sum[j] * rank[j] for j in range(n)) for i in range(n)
        ]
    top = max(rank) or 1.0
    return [r / top for r in rank]


def score(s: Sentence, centrality: float, first: bool, last: bool, idf: Idf) -> float:
    """Weights fitted to which sentences the section pass cited on 20 papers; see decision 024."""
    text = s.text
    terms = content(text)
    points = 0.5 * centrality + 0.85 * bool(CUE.search(text)) + 0.95 * bool(MEASURE.search(text))
    points += 0.75 * bool(COMPARE.search(text)) + 0.4 * bool(FIGURE.search(text)) + 0.25 * (first or last)
    points += 0.8 * min(len(terms) / 25, 1.0) + 0.55 * min(sum(idf(w) for w in set(terms)) / 60, 1.0)
    # Fragments leaked from figures (axis ticks, legends) rank last.
    return points * (0.3 if len(terms) < 4 else 1.0)


def shortlist(part: Part, idf: Idf, bounds: dict[str, tuple[str, str]]) -> list[Sentence]:
    """The best share of a part's sentences with their neighbours, in reading order; `bounds` maps section ids."""
    sentences = part.sentences
    if len(sentences) <= LEAST:
        return sentences
    central = textrank([s.text for s in sentences], idf)

    def points(i: int) -> float:
        s = sentences[i]
        first, last = bounds.get(s.section_id or "", ("", ""))
        return score(s, central[i], s.id == first, s.id == last, idf)

    ranked = sorted(range(len(sentences)), key=lambda i: -points(i))
    chosen = set(ranked[: max(LEAST, round(len(sentences) * KEEP))])
    with_context = {j for i in chosen for j in range(i - NEIGHBOURS, i + NEIGHBOURS + 1) if 0 <= j < len(sentences)}
    return [sentences[i] for i in sorted(with_context)]


def section_bounds(doc: DocModel) -> dict[str, tuple[str, str]]:
    return {s.id: (s.sentence_ids[0], s.sentence_ids[-1]) for s in doc.sections if s.sentence_ids}


def render_shortlist(title: str, part: Part, kept: list[Sentence]) -> str:
    """The part as the model reads it in shortlist mode; skipped stretches are marked so it does not join them."""
    lines = [f"TITLE: {title or 'Untitled'}", "", f"## {part.name}"]
    index = {s.id: i for i, s in enumerate(part.sentences)}
    last = -1
    for s in kept:
        if last >= 0 and index[s.id] > last + 1:
            lines.append("[...]")
        lines.append(f"[{s.id}] {s.text}")
        last = index[s.id]
    return "\n".join(lines) + "\n"

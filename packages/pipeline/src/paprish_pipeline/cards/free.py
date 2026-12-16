"""Cards made from the map's links and the paper's terms, with no model."""

import hashlib
import re
from typing import Literal

from papergraph import (
    CardBody,
    CardEnd,
    CardLink,
    DocModel,
    Edge,
    EdgeType,
    Glossary,
    Node,
    PaperGraph,
    VerificationStatus,
)
from paprish_pipeline.cards.wording import bylines, cited, tidy, uncited

type Blank = Literal["source", "target"]

LINKS = 6
TERMS = 8
MIN_MEANING = 7
_MID_SENTENCE = re.compile(r"(?:this|these|we|our|first|second|third)\w*\b", re.I)
CHOICES = 4

# For a blank source and for a blank target.
ASKS: dict[EdgeType, tuple[str, str]] = {
    EdgeType.SUPPORTS: ("What evidence backs this up?", "What does this back up?"),
    EdgeType.CONTRADICTS: ("What pulls against this?", "What does this pull against?"),
    EdgeType.MITIGATES: ("What softens this problem?", "Which problem does this soften?"),
    EdgeType.BUILDS_ON: ("What in this paper builds on this?", "What does this build on?"),
    EdgeType.DEPARTS_FROM: ("What in this paper breaks away from this?", "What does this break away from?"),
    EdgeType.COMPARED_WITH: ("What was measured against this?", "What was this measured against?"),
    EdgeType.ILLUSTRATES: ("Which figure shows this?", "What does this figure show?"),
}


def shuffled(options: list[str], seed: str) -> list[str]:
    """The same order every time for the same card, so a card never moves under the reader."""
    return sorted(options, key=lambda o: hashlib.sha256(f"{seed}|{o}".encode()).digest())


def _usable(n: Node) -> bool:
    return not n.synthetic and n.verification.status != VerificationStatus.FAILED


def _readable(n: Node) -> bool:
    """Some cited works are named by a bare list of authors, which gives nothing to choose by."""
    return len(n.label) <= 110 and n.label.count(" and ") < 3


def _others(e: Edge, blank: Blank, by_id: dict[str, Node], graph: PaperGraph) -> list[str]:
    """Wrong choices for the blank end: topics of its kind with no path that could make them right too."""
    answer, shown = (by_id[e.target], e.source) if blank == "target" else (by_id[e.source], e.target)
    related = {answer.id, shown} | {x.source for x in graph.edges if x.target == shown and x.type != EdgeType.CONTAINS}
    related |= {x.target for x in graph.edges if x.source == shown and x.type != EdgeType.CONTAINS}
    # What sits inside a right answer, or backs it up, is a right answer as well.
    growing = True
    while growing:
        more = {
            x.target if x.type == EdgeType.CONTAINS else x.source
            for x in graph.edges
            if x.type in (EdgeType.CONTAINS, EdgeType.SUPPORTS)
            and (x.source if x.type == EdgeType.CONTAINS else x.target) in related
        }
        growing = not more <= related
        related |= more
    ranked = sorted(by_id.values(), key=lambda n: (-n.importance, n.id))
    labels = [tidy(n.label) for n in ranked if n.type == answer.type and n.id not in related]
    return [x for x in dict.fromkeys(labels) if x != tidy(answer.label)][: CHOICES - 1]


def link_cards(graph: PaperGraph, doc: DocModel | None = None) -> list[CardBody]:
    by_id = {n.id: n for n in graph.nodes if _usable(n) and _readable(n)}
    ranked = sorted(
        (e for e in graph.edges if e.type in ASKS and e.source in by_id and e.target in by_id),
        key=lambda e: (-by_id[e.source].importance - by_id[e.target].importance, e.id),
    )
    names = bylines(by_id.values())
    cards: list[CardBody] = []
    used: set[str] = set()
    for e in ranked:
        ends: dict[Blank, Node] = {"target": by_id[e.target], "source": by_id[e.source]}
        options = {b: _others(e, b, by_id, graph) for b in ends}
        if used & {e.source, e.target}:
            continue
        blank = max(options, key=lambda b: len(options[b]))
        if len(options[blank]) < 2:
            continue
        answer = ends[blank]
        used |= {e.source, e.target}
        source, target = (CardEnd(id=n.id, label=tidy(n.label), type=n.type) for n in (ends["source"], ends["target"]))
        cards.append(
            CardBody(
                kind="link",
                prompt=ASKS[e.type][0 if blank == "source" else 1],
                answer=tidy(answer.label),
                choices=shuffled([tidy(answer.label), *options[blank]], e.id),
                why=e.rationale,
                cites=cited(e.rationale, doc),
                bylines={k: v for k, v in names.items() if k in {source.label, target.label, *options[blank]}},
                spans=e.spans or answer.spans[:1],
                link=CardLink(source=source, target=target, relation=e.type, blank=blank),
            )
        )
        if len(cards) == LINKS:
            break
    return cards


def term_cards(glossary: Glossary) -> list[CardBody]:
    """Shows a term's meaning and asks for the term, leaving out meanings that give it away."""
    cards = []
    for t in glossary.terms:
        names = list(dict.fromkeys([t.term, *t.forms]))
        if (
            len(t.meaning.split()) < MIN_MEANING
            or _MID_SENTENCE.match(t.meaning)
            or any(re.search(rf"(?<!\w){re.escape(n)}(?!\w)", t.meaning, re.I) for n in names if len(n) > 1)
        ):
            continue
        cards.append(CardBody(kind="term", prompt=uncited(t.meaning), answer=t.term, accept=names))
        if len(cards) == TERMS:
            break
    return cards

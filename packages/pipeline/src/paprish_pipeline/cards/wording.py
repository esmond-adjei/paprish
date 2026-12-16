"""How the paper's own text and works are worded on a card."""

import re
from collections.abc import Iterable

from papergraph import DocModel, Node, SourceSpan

_CITE = re.compile(r"\s*\[\s*s\d+(?:\s*[,;]\s*s\d+)*\s*\]")
_ID = re.compile(r"s\d+")
# A PDF can lose the space after a small word, as in "Estimation ofDependences".
_GLUED = re.compile(r"\b(of|and|the|for|with|from|in|on|to|by)(?=[A-Z][a-z]{2})")


def tidy(text: str) -> str:
    return _GLUED.sub(r"\1 ", " ".join(text.split()))


def uncited(text: str) -> str:
    """Without the sentence ids a model puts after what it says."""
    return _CITE.sub("", text)


def cited(text: str | None, doc: DocModel | None) -> list[SourceSpan]:
    """The sentences named in a text, in the order it names them."""
    by_id = {s.id: s for s in doc.sentences} if doc and text else {}
    ids = dict.fromkeys(i for m in _CITE.findall(text or "") for i in _ID.findall(m))
    return [
        SourceSpan(quote=s.text, page=s.page, section=s.section, sentence_ids=[s.id], bboxes=s.bboxes)
        for s in (by_id.get(i) for i in ids)
        if s
    ]


def byline(n: Node) -> str | None:
    """Who wrote a cited work and when, such as "Cortes and Vapnik, 1995"."""
    ref = n.reference
    if ref is None:
        return None
    who = ref.authors_display
    if not who and ref.authors:
        names = [a.split()[-1] for a in ref.authors if a.split()]
        who = " and ".join(names) if len(names) < 3 else f"{names[0]} et al."
    return ", ".join(str(x) for x in (who, ref.year) if x) or None


def bylines(nodes: Iterable[Node]) -> dict[str, str]:
    return {tidy(n.label): b for n in nodes if (b := byline(n))}

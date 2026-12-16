"""Which papers in the library look like copies of the same one."""

import re
import unicodedata
from collections import defaultdict
from collections.abc import Iterable
from itertools import combinations

from papergraph import DuplicateCopy, DuplicateGroup, PaperRecord

_ARXIV_DOI = "10.48550/arxiv."
# Without authors to compare, a short title such as "Lecture notes" says too little.
_TELLING_WORDS = 4


def _words(text: str) -> list[str]:
    plain = unicodedata.normalize("NFKD", text).lower()
    return re.findall(r"[^\W_]+", "".join(c for c in plain if not unicodedata.combining(c)))


def _surnames(authors: list[str]) -> set[str]:
    names = (_words(a.split(",")[0]) for a in authors)
    return {n[-1] for n in names if n}


def _ids(paper: PaperRecord) -> Iterable[tuple[str, str]]:
    doi = re.sub(r"^(https?://(dx\.)?doi\.org/|doi:)", "", (paper.doi or "").strip().lower())
    arxiv = paper.arxiv_id or (doi.removeprefix(_ARXIV_DOI) if doi.startswith(_ARXIV_DOI) else "")
    if arxiv:
        yield "arxiv", re.sub(r"v\d+$", "", arxiv.lower())
    if doi and not doi.startswith(_ARXIV_DOI):
        yield "doi", doi


def _same_authors(a: PaperRecord, b: PaperRecord, words: int) -> bool:
    mine, theirs = _surnames(a.authors), _surnames(b.authors)
    return bool(mine & theirs) if mine and theirs else words >= _TELLING_WORDS


def find_groups(papers: list[PaperRecord], apart: set[tuple[str, str]]) -> list[list[PaperRecord]]:
    """Papers that are copies of each other; `apart` holds pairs known to differ, smaller id first."""
    alike: dict[tuple[str, str], list[PaperRecord]] = defaultdict(list)
    for p in papers:
        for key in _ids(p):
            alike[key].append(p)
        alike["title", " ".join(_words(p.title))].append(p)

    group = {p.id: p.id for p in papers}

    def top(pid: str) -> str:
        while group[pid] != pid:
            pid = group[pid]
        return pid

    for (kind, shared), found in alike.items():
        for a, b in combinations(found, 2):
            if (min(a.id, b.id), max(a.id, b.id)) in apart:
                continue
            if kind == "title" and (not shared or not _same_authors(a, b, len(shared.split()))):
                continue
            group[top(a.id)] = top(b.id)

    members: dict[str, list[PaperRecord]] = defaultdict(list)
    for p in papers:
        members[top(p.id)].append(p)
    return [found for found in members.values() if len(found) > 1]


def _worth(copy: DuplicateCopy) -> tuple[object, ...]:
    """A map and a read PDF cannot move to another copy; highlights and details can."""
    p = copy.paper
    details = sum(bool(x) for x in (p.authors, p.year, p.venue, p.doi, p.arxiv_id, p.abstract))
    return (
        p.has_pdf,
        p.graph_version is not None,
        p.has_document,
        copy.highlights + copy.chats + copy.has_notes,
        details,
        copy.read_seconds,
        -p.created_at.timestamp(),
    )


def ranked(copies: list[DuplicateCopy]) -> DuplicateGroup:
    return DuplicateGroup(copies=sorted(copies, key=_worth, reverse=True))

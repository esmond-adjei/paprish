import re
from typing import Literal

PaperKind = Literal[
    "journal-article",
    "conference-paper",
    "preprint",
    "thesis",
    "book",
    "book-section",
    "report",
    "manuscript",
    "web-page",
    "document",
]

_ZOTERO: dict[str, PaperKind] = {
    "journalArticle": "journal-article",
    "magazineArticle": "journal-article",
    "newspaperArticle": "journal-article",
    "conferencePaper": "conference-paper",
    "preprint": "preprint",
    "thesis": "thesis",
    "book": "book",
    "bookSection": "book-section",
    "report": "report",
    "manuscript": "manuscript",
    "webpage": "web-page",
    "blogPost": "web-page",
    "forumPost": "web-page",
}

_CONFERENCE = re.compile(
    r"proceedings|conference|symposium|workshop|\bconf\b|\b(icc|infocom|globecom|wcnc|vtc|neurips|nips|icml|"
    r"iclr|cvpr|iccv|eccv|aaai|ijcai|acl|emnlp|naacl|kdd|sigcomm|mobicom|mobisys|sensys|icra|iros|chi)\b",
    re.I,
)
_PREPRINT = re.compile(r"arxiv|preprint|biorxiv|medrxiv|ssrn|research square", re.I)


def from_zotero(item_type: str | None) -> PaperKind | None:
    return _ZOTERO.get(item_type or "")


def guess(venue: str | None, arxiv_id: str | None) -> PaperKind:
    """A best guess from the venue, for papers whose source did not say what they are."""
    v = (venue or "").strip()
    if re.search(r"thesis|dissertation", v, re.I):
        return "thesis"
    if re.search(r"technical report|tech\.? rep", v, re.I):
        return "report"
    # A journal, whatever its name says.
    if re.fullmatch(r"proceedings of the ieee", v, re.I):
        return "journal-article"
    if _CONFERENCE.search(v):
        return "conference-paper"
    if v and not _PREPRINT.search(v):
        return "journal-article"
    return "preprint" if arxiv_id or v else "document"

import pytest

from papergraph.kinds import from_zotero, guess


@pytest.mark.parametrize(
    ("venue", "arxiv_id", "kind"),
    [
        ("ICC 2025 - IEEE International Conference on Communications", None, "conference-paper"),
        ("Proceedings of the 2nd ACM Workshop", None, "conference-paper"),
        ("IEEE Internet of Things Journal", None, "journal-article"),
        ("Proceedings of the IEEE", None, "journal-article"),
        ("Discover Computing", None, "journal-article"),
        ("arXiv preprint arXiv:2401.01234", None, "preprint"),
        (None, "2401.01234", "preprint"),
        ("PhD thesis, MIT", None, "thesis"),
        ("Technical Report UCB/EECS-2020-1", None, "report"),
        (None, None, "document"),
    ],
)
def test_a_paper_without_a_stated_type_is_guessed_from_its_venue(
    venue: str | None, arxiv_id: str | None, kind: str
) -> None:
    assert guess(venue, arxiv_id) == kind


def test_zotero_item_types_are_kept() -> None:
    assert from_zotero("conferencePaper") == "conference-paper"
    assert from_zotero("bookSection") == "book-section"
    assert from_zotero("computerProgram") is None
    assert from_zotero(None) is None

from paprish_pipeline.library import Paper, citations, clean, search, terms
from paprish_pipeline.testing import small_doc


def _papers() -> list[Paper]:
    doc = small_doc()
    return [Paper("aaa", "A faster sort", doc), Paper("bbb", "Heaps revisited", doc.model_copy(deep=True))]


def test_terms_drop_filler_and_plurals() -> None:
    assert terms("How do the papers sort items, in seconds?") == ["sort", "item", "second"]


def test_search_finds_matching_sentences_with_neighbours_per_paper() -> None:
    papers = _papers()
    passages = search(papers, "How many items does it sort?")
    assert [p.id for p, _ in passages.papers] == ["aaa", "bbb"]
    ids = [s.id for s in passages.papers[0][1]]
    assert "s0005" in ids
    assert len(ids) > 1
    text = passages.render()
    assert text.startswith("PAPER 1: A faster sort\n")
    assert "[1:s0005] Our method sorts 40K items in 2.5 seconds." in text
    assert "[2:s0005]" in text
    assert search(papers, "the of and").papers == []


def test_markers_point_at_papers_and_are_checked_by_code() -> None:
    papers = _papers()
    passages = search(papers, "How many items does it sort?")
    answer = clean("Paper one sorts fast [1:s0005], paper three does not [3:s0005], nor [1:s0999].", passages)
    assert answer == "Paper one sorts fast [aaa:s0005], paper three does not, nor."
    cited = citations(answer, papers)
    assert [(c.paper_id, c.sentence_id, c.title) for c in cited] == [("aaa", "s0005", "A faster sort")]
    assert cited[0].quote == "Our method sorts 40K items in 2.5 seconds."

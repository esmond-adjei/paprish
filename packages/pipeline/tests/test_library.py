from pathlib import Path

import numpy as np

from paprish_pipeline.library import Paper, citations, clean, rank, search, terms
from paprish_pipeline.meaning import Vectors, load, nearest, save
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
    answer = clean("Paper one sorts fast [1:s0005, s0006], paper three does not [3:s0005], nor [1:s0999].", passages)
    assert answer == "Paper one sorts fast [aaa:s0005] [aaa:s0006], paper three does not, nor."
    cited = citations(answer, papers)
    assert [(c.paper_id, c.sentence_id, c.title) for c in cited] == [
        ("aaa", "s0005", "A faster sort"),
        ("aaa", "s0006", "A faster sort"),
    ]
    assert cited[0].quote == "Our method sorts 40K items in 2.5 seconds."


def test_a_sentence_near_in_meaning_is_found_without_a_shared_word() -> None:
    papers = _papers()
    memory = next(s.id for s in papers[0].doc.sentences if "memory" in s.text)
    assert rank(papers, "How much RAM?", 5) == []
    found = rank(papers, "How much RAM?", 5, meaning=[("aaa", memory)])
    assert [(p.id, p.doc.sentences[i].id) for _, p, i in found] == [("aaa", memory)]


def test_keywords_and_meaning_both_lift_a_sentence() -> None:
    papers = _papers()
    fast = rank(papers, "items sorted", 3)
    other = next(s.id for s in papers[1].doc.sentences if "memory" in s.text)
    fused = rank(
        papers, "items sorted", 3, meaning=[(fast[0][1].id, fast[0][1].doc.sentences[fast[0][2]].id), ("bbb", other)]
    )
    assert (fused[0][1].id, fused[0][2]) == (fast[0][1].id, fast[0][2])
    assert ("bbb", other) in [(p.id, p.doc.sentences[i].id) for _, p, i in fused]


def test_vectors_keep_and_the_nearest_clear_the_floor(tmp_path: Path) -> None:
    v = Vectors("m", ["s1", "s2"], np.array([[1, 0], [0.6, 0.8]], dtype=np.float32))
    save(tmp_path / "p.npz", v)
    assert load(tmp_path / "p.npz", "other") is None
    back = load(tmp_path / "p.npz", "m")
    assert back is not None
    assert back.ids == ["s1", "s2"]
    assert nearest(np.array([0.0, 1.0], dtype=np.float32), {"p": back}) == [("p", "s2")]

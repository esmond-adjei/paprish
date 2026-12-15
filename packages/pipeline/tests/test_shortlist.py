from papergraph import Sentence
from paprish_pipeline.extract.render import Part
from paprish_pipeline.extract.shortlist import LEAST, render_shortlist, shortlist, textrank
from paprish_pipeline.rules.text import Idf

FILLER = [f"The setting is described here in some plain words, number {i} of the background part." for i in range(20)]
KEY = "Our method outperforms the baseline by 12% while using 3x less memory than prior systems."


def _part(texts: list[str]) -> Part:
    return Part(name="3 Results", sentences=[Sentence(id=f"s{i:04d}", text=t, page=1) for i, t in enumerate(texts)])


def test_central_sentences_rank_higher() -> None:
    texts = ["Sorting lists fast matters.", "Fast sorting of lists is our aim.", "Bananas are yellow."]
    rank = textrank(texts, Idf(texts))
    assert rank[2] < min(rank[0], rank[1])


def test_results_and_cues_are_kept_and_gaps_are_marked() -> None:
    part = _part([*FILLER[:10], KEY, *FILLER[10:], "1 2 3"])
    shown = shortlist(part, Idf(s.text for s in part.sentences), {})
    ids = [s.id for s in shown]
    assert "s0010" in ids
    assert "s0021" not in ids
    assert ids == sorted(ids)
    assert len(shown) < len(part.sentences)
    assert "[...]" in render_shortlist("Paper", part, shown)


def test_a_short_part_is_kept_whole() -> None:
    part = _part(FILLER[:LEAST])
    assert shortlist(part, Idf(FILLER), {}) == part.sentences

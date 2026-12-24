# ruff: noqa: RUF001
from collections import Counter

import numpy as np

from papergraph import PageInfo
from paprish_pipeline.parse import references, sentences
from paprish_pipeline.parse.layout import Region
from paprish_pipeline.parse.local import Block, _blocks, _Reader, _spaced
from paprish_pipeline.parse.text import Char, Hyphens, Word, flow, lines


def _split(text: str) -> list[str]:
    return [text[a:b] for a, b in sentences.spans(text)]


def test_sentences_end_where_a_reader_would_end_them() -> None:
    assert _split("It scores 28.4 BLEU. See Fig. 3 and Smith et al. 2019 for more. Done.") == [
        "It scores 28.4 BLEU.",
        "See Fig. 3 and Smith et al. 2019 for more.",
        "Done.",
    ]
    assert _split("Networks learn this.12,13 They also forget.[4] So J. Smith says.") == [
        "Networks learn this.12,13",
        "They also forget.[4]",
        "So J. Smith says.",
    ]


def test_references_are_read_in_the_common_styles() -> None:
    cases = {
        "[2] D. Bahdanau, K. Cho, and Y. Bengio. Neural machine translation. CoRR, abs/1409.0473, 2014.": (
            "Neural machine translation",
            "D. Bahdanau",
            2014,
        ),
        "[7] J. Pan and J. Hong, “Future edge cloud,” IoT J., vol. 5, 2018.": (
            "Future edge cloud",
            "J. Pan",
            2018,
        ),
        "Agrawal, R., & Pandey, N. (2024). Neuro-symbolic AI. Technology, 9(1).": (
            "Neuro-symbolic AI",
            "R. Agrawal",
            2024,
        ),
        "1. Zheng, K., Han, J. M. & Polu, S. MiniF2F: a benchmark. Preprint (2022).": (
            "MiniF2F: a benchmark",
            "K. Zheng",
            2022,
        ),
    }
    for raw, (title, author, year) in cases.items():
        entry = references.read(raw, 0)
        assert (entry.title, entry.authors[0], entry.year) == (title, author, year)
    assert references.read("[1] A. B. Coe. A title here. arXiv:1409.0473, 2014.", 0).arxiv_id == "1409.0473"


def test_citations_find_their_references() -> None:
    numbered = references.Finder([references.read(f"[{n}] A. Coe. Some title {n}. 2014.", n) for n in range(1, 8)])
    assert [m.bib_id for m in numbered.brackets("As shown [1, 3-5].")] == ["b1", "b3", "b4", "b5"]
    assert [m.bib_id for m in numbered.brackets("From [2]–[4].")] == ["b2", "b4", "b3"]
    assert not list(numbered.brackets("The range [0, 1] and an array x[i]."))
    named = references.Finder(
        [references.read("[Horvitz and Klein, 1995] Eric Horvitz and Adrian Klein. Reasoning about proofs. 1995.", 1)]
    )
    assert [m.bib_id for m in named.names("as before [Horvitz and Klein, 1995]")] == ["b1"]


def _words(text: str, x: float, y: float, size: float = 10) -> list[Word]:
    out = []
    for part in text.split():
        chars = [Char(c, 1, x + i * 5, y, x + i * 5 + 5, y + size) for i, c in enumerate(part)]
        x += 5 * len(part) + 4
        out.append(Word(chars, spaced=True))
    return out


def test_broken_words_are_joined_unless_the_paper_hyphenates_them() -> None:
    rows = _words("a trans-", 0, 0) + _words("former is state-of-the-", 0, 12) + _words("art", 0, 24)
    hyphens = Hyphens(_words("transformer state-of-the-art", 0, 0))
    assert flow(lines(rows), hyphens).text == "a transformer is state-of-the-art"


def test_regions_become_sections_sentences_and_captions() -> None:
    page = [
        ("doc_title", "A Small Paper", 10),
        ("text", "Ann Coe, Some University", 30),
        ("paragraph_title", "1 Introduction", 60),
        ("text", "We sort faster [1]. It", 80),
        ("image", "", 100),
        ("figure_title", "Figure 1: The method.", 160),
        ("text", "works.", 180),
        ("paragraph_title", "References", 200),
        ("reference_content", "[1] B. Dee. A title of some length. 2014.", 220),
    ]
    regions, words = [], []
    for label, text, y in page:
        regions.append(Region(label, 0.9, 0, y - 2, 300, y + (50 if label == "image" else 12)))
        words += _words(text, 0, y)
    hyphens = Hyphens(words)
    blocks: list[Block] = _blocks(regions, words, 1, hyphens)
    doc = _Reader([PageInfo(n=1, width=300, height=400)], blocks, hyphens).read()
    assert doc.title == "A Small Paper"
    assert [(s.n, s.title) for s in doc.sections] == [("1", "Introduction")]
    assert [(s.text, s.section, s.bib_ids) for s in doc.sentences] == [
        ("We sort faster [1].", "Introduction", ["b0"]),
        ("It works.", "Introduction", []),
        ("The method.", "Figure 1", []),
    ]
    assert len(doc.sentences[1].bboxes) == 2
    figure = doc.figures[0]
    assert (figure.label, figure.bboxes[0].y0, figure.bboxes[0].y1) == ("Figure 1", 98, 172)
    assert np.isclose(doc.sentences[0].bboxes[0].y0, 80)


def test_a_raised_number_is_a_citation_only_where_the_paper_cites_that_way() -> None:
    def cited(first: list[Word]) -> list[list[str]]:
        five = Word([Char("5", 1, 100, 39, 103, 45)])
        rows = {20: first, 40: [*_words("Then we train on 10", 0, 40), five, *_words("runs.", 110, 40)]}
        listed = [(f"[{n}] B. Dee. A title of some length {n}. 2014.", 100 + 20 * n) for n in range(1, 7)]
        regions = [Region("paragraph_title", 0.9, 0, 0, 300, 12)]
        regions += [Region("text", 0.9, 0, y - 2, 300, y + 12) for y in rows]
        regions += [Region("reference_content", 0.9, 0, y - 2, 400, y + 12) for _, y in listed]
        rows[0] = _words("1 Introduction", 0, 0)
        words = [w for row in rows.values() for w in row] + [w for text, y in listed for w in _words(text, 0, y)]
        hyphens = Hyphens(words)
        doc = _Reader([PageInfo(n=1, width=400, height=400)], _blocks(regions, words, 1, hyphens), hyphens).read()
        return [s.bib_ids for s in doc.sentences]

    assert cited(_words("We sort as before [3].", 0, 20)) == [["b2"], []]
    assert cited(_words("We sort as before.", 0, 20)) == [[], ["b4"]]


def test_small_capitals_close_up_but_a_keeps_its_space() -> None:
    seen = Counter({"survey": 4, "proofs": 2, "pproach": 1, "approach": 6, "framework": 3, "ramework": 1})
    titles = ["A SURVEY OF METHODS", "A PROOFS", "A PPROACH", "A F RAMEWORK", "I NTRODUCTION"]
    assert [_spaced(t, seen) for t in titles] == [
        "A SURVEY OF METHODS",
        "A PROOFS",
        "APPROACH",
        "A FRAMEWORK",
        "INTRODUCTION",
    ]

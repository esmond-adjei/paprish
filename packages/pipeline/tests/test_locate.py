import pytest

from paprish_pipeline.parse.locate import Quote, find_quotes
from paprish_pipeline.parse.pdf import open_pdf
from paprish_pipeline.parse.text import page_words
from paprish_pipeline.testing import make_pages, make_pdf


def test_quotes_are_found_on_the_nearest_page_whatever_their_spacing() -> None:
    pdf = make_pages([["A cover page."], ["Sorting is slow in practice."], ["Sorting is slow", "in practice."]])
    near, spaced, far = find_quotes(
        pdf,
        [
            Quote("Sorting is slow in practice.", 3),
            Quote("Sort-\ning is  slow in practice", 2),
            Quote("Sorting is slow in practice.", 1),
        ],
    )
    assert [b.page for b in near or []] == [3, 3]
    assert [b.page for b in spaced or []] == [2]
    assert [b.page for b in far or []] == [2]


def test_a_quote_that_is_not_there_has_no_place() -> None:
    pdf = make_pages([["Sorting is slow."], ["Sorting is fast."]])
    assert find_quotes(pdf, [Quote("Nothing like it in here", 1), Quote("", 1), Quote("fast", 1)]) == [None] * 3


def test_symbols_without_a_character_do_not_shift_a_quote() -> None:
    symbol = b"/BaseFont /Helvetica /Encoding << /Differences [122 /u1D465] >>"
    pdf = make_pdf(["Let zzzzzz be. Quoted here."]).replace(b"/BaseFont /Helvetica", symbol)
    (found,) = find_quotes(pdf, [Quote("Quoted here.", 1)])
    with open_pdf(pdf) as opened:
        word = next(w for w in page_words(opened[0], 1) if w.text == "Quoted")
    assert found is not None
    assert found[0].x0 == pytest.approx(word.x0, abs=1)

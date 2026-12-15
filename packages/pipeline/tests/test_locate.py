from paprish_pipeline.parse.locate import Quote, find_quotes
from paprish_pipeline.testing import make_pages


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

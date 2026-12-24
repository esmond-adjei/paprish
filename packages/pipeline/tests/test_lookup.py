import httpx2
import pytest

from paprish_pipeline.sources.lookup import DetailsLookupError, fetch_crossref, find_ids, lookup, parse_crossref
from paprish_pipeline.testing import make_pdf

ATOM = b"""<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>http://arxiv.org/abs/1706.03762v7</id>
<title>Attention Is All You Need</title><published>2017-06-12T00:00:00Z</published>
<summary>The dominant models.</summary><author><name>Ashish Vaswani</name></author></entry></feed>"""

WORK = {
    "message": {
        "title": ["A Sorted  Result"],
        "author": [{"given": "Grace", "family": "Hopper"}, {"name": "The Sorting Group"}],
        "issued": {"date-parts": [[2019, 3]]},
        "container-title": ["Journal of Order"],
        "abstract": "<jats:title>Abstract</jats:title><jats:p>We sort <jats:italic>fast</jats:italic>.</jats:p>",
    }
}


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("arXiv:1706.03762v7 [cs.CL] 2 Aug 2023", ("1706.03762v7", None)),
        ("We extend BERT (arXiv:1810.04805). arXiv:1706.03762v7 [cs.CL]", ("1706.03762v7", None)),
        ("arXiv: hep-th/9901001", ("hep-th/9901001", None)),
        ("Published at https://doi.org/10.1145/3292500.3330701.", (None, "10.1145/3292500.3330701")),
        ("DOI: 10.1007/s00453-019-00566-y)", (None, "10.1007/s00453-019-00566-y")),
        ("Nothing to see. 1706.03762 alone is not a stamp.", (None, None)),
    ],
)
def test_ids_on_a_first_page(text: str, expected: tuple[str | None, str | None]) -> None:
    assert find_ids(text) == expected


def test_crossref_work() -> None:
    found = parse_crossref(WORK, "10.1/x")
    assert (found.title, found.authors, found.year, found.venue) == (
        "A Sorted Result",
        ["Grace Hopper", "The Sorting Group"],
        2019,
        "Journal of Order",
    )
    assert found.abstract == "We sort fast."


async def test_a_crossref_failure_or_untitled_work_is_a_lookup_error() -> None:
    with pytest.raises(DetailsLookupError):
        parse_crossref({"message": {}}, "10.1/x")
    async with httpx2.AsyncClient(transport=httpx2.MockTransport(lambda _: httpx2.Response(404))) as c:
        with pytest.raises(DetailsLookupError):
            await fetch_crossref("10.1/x", c)


async def test_lookup_prefers_the_arxiv_stamp() -> None:
    seen: list[str] = []

    def answer(request: httpx2.Request) -> httpx2.Response:
        seen.append(request.url.host)
        return httpx2.Response(200, content=ATOM)

    data = make_pdf(["arXiv:1706.03762v7 [cs.CL] and doi 10.1/elsewhere"])
    async with httpx2.AsyncClient(transport=httpx2.MockTransport(answer)) as c:
        found = await lookup(data, c)
    assert found is not None
    assert (found.title, found.arxiv_id, found.abstract) == (
        "Attention Is All You Need",
        "1706.03762v7",
        "The dominant models.",
    )
    assert seen == ["export.arxiv.org"]


@pytest.mark.parametrize(
    ("lines", "title"),
    [
        (["Attention Is All", "You Need", "arXiv:1706.03762"], "Attention Is All You Need"),
        (["Our Own Paper", "We extend arXiv:1706.03762."], None),
        (["A Sorted", "Result", "doi:10.1234/x cites arXiv:1706.03762"], "A Sorted Result"),
        (["Our Own Paper", "We extend doi:10.1234/x"], None),
    ],
)
async def test_details_of_a_paper_the_page_only_cites_are_not_used(lines: list[str], title: str | None) -> None:
    def answer(request: httpx2.Request) -> httpx2.Response:
        arxiv = request.url.host == "export.arxiv.org"
        return httpx2.Response(200, content=ATOM) if arxiv else httpx2.Response(200, json=WORK)

    async with httpx2.AsyncClient(transport=httpx2.MockTransport(answer)) as c:
        found = await lookup(make_pdf(lines), c)
    assert (found.title if found else None) == title


async def test_lookup_finds_nothing_on_a_plain_page() -> None:
    async with httpx2.AsyncClient(transport=httpx2.MockTransport(lambda _: httpx2.Response(500))) as c:
        assert await lookup(make_pdf(["Just words."]), c) is None

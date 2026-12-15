import json

import httpx2
import pytest

from paprish_pipeline.sources.discover import (
    DiscoverError,
    Found,
    arxiv_query,
    find,
    merged,
    parse_arxiv_feed,
    parse_openalex,
)

FEED = b"""<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <id>http://arxiv.org/abs/1706.03762v7</id>
    <published>2017-06-12T17:57:34Z</published>
    <title>Attention Is All
      You Need</title>
    <summary>The dominant sequence transduction models...</summary>
    <author><name>Ashish Vaswani</name></author>
    <author><name>Noam Shazeer</name></author>
  </entry>
</feed>"""

WORKS = {
    "results": [
        {
            "title": "Attention is All you Need",
            "doi": "https://doi.org/10.48550/arxiv.1706.03762",
            "publication_year": 2017,
            "cited_by_count": 90000,
            "authorships": [{"author": {"display_name": "Ashish Vaswani"}}],
            "abstract_inverted_index": {"The": [0], "dominant": [1], "models": [2]},
            "locations": [],
        },
        {
            "title": "Deep Residual Learning",
            "doi": "https://doi.org/10.1109/cvpr.2016.90",
            "publication_year": 2016,
            "cited_by_count": 150000,
            "authorships": [],
            "primary_location": {"landing_page_url": "https://ieeexplore.ieee.org/document/7780459"},
            "locations": [{"landing_page_url": "https://arxiv.org/abs/1512.03385v1"}],
        },
        {"title": "", "doi": None},
    ]
}


def test_arxiv_entries_become_found_papers_without_versions() -> None:
    [f] = parse_arxiv_feed(FEED)
    assert (f.title, f.arxiv_id, f.year, f.authors) == (
        "Attention Is All You Need",
        "1706.03762",
        2017,
        ["Ashish Vaswani", "Noam Shazeer"],
    )
    assert f.url == "https://arxiv.org/abs/1706.03762"
    with pytest.raises(DiscoverError):
        parse_arxiv_feed(b"not xml")


def test_openalex_works_give_abstract_citations_and_any_arxiv_copy() -> None:
    attention, resnet = parse_openalex(WORKS)
    assert attention.arxiv_id == "1706.03762"
    assert attention.doi is None
    assert attention.abstract == "The dominant models"
    assert resnet.arxiv_id == "1512.03385"
    assert resnet.doi == "10.1109/cvpr.2016.90"
    assert resnet.cited_by == 150000


def test_arxiv_queries_need_every_word() -> None:
    assert arxiv_query("radix sort, GPUs") == "all:radix AND all:sort AND all:GPUs"


def test_merging_alternates_sources_and_keeps_one_of_each_paper() -> None:
    a = [Found("Attention is all you need", arxiv_id="1706.03762", cited_by=9), Found("B")]
    b = [Found("Attention Is All You Need", arxiv_id="1706.03762"), Found("C"), Found("D")]
    out = merged(a, b, limit=3)
    assert [f.title for f in out] == ["Attention is all you need", "B", "C"]
    assert out[0].cited_by == 9


async def test_one_source_down_still_finds_papers_and_both_down_says_so() -> None:
    def half(request: httpx2.Request) -> httpx2.Response:
        if "openalex" in request.url.host:
            return httpx2.Response(503)
        assert request.url.params["search_query"] == "all:attention"
        return httpx2.Response(200, content=FEED)

    async with httpx2.AsyncClient(transport=httpx2.MockTransport(half)) as c:
        assert [f.arxiv_id for f in await find("attention", client=c)] == ["1706.03762"]

    def json_only(request: httpx2.Request) -> httpx2.Response:
        if "openalex" in request.url.host:
            return httpx2.Response(200, content=json.dumps(WORKS))
        return httpx2.Response(500)

    async with httpx2.AsyncClient(transport=httpx2.MockTransport(json_only)) as c:
        assert len(await find("attention", client=c)) == 2

    async with httpx2.AsyncClient(transport=httpx2.MockTransport(lambda _: httpx2.Response(500))) as c:
        with pytest.raises(DiscoverError):
            await find("attention", client=c)

import httpx2
import pytest

from paprish_pipeline.sources.arxiv import ArxivError, fetch_meta, fetch_pdf, parse_arxiv_id, parse_atom

ATOM = b"""<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom"><entry>
<id>http://arxiv.org/abs/1234.56789v1</id><title>A Small
  Paper</title><published>2012-01-02T00:00:00Z</published><summary> Short. </summary>
<author><name>Ada Lovelace</name></author><arxiv:journal_ref>J. Sorting</arxiv:journal_ref></entry></feed>"""


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("1706.03762", "1706.03762"),
        (" arXiv:1706.03762v7 ", "1706.03762v7"),
        ("https://arxiv.org/abs/1706.03762", "1706.03762"),
        ("https://arxiv.org/pdf/1706.03762v7.pdf", "1706.03762v7"),
        ("arxiv.org/html/2401.00001v2#S3", "2401.00001v2"),
        ("https://arxiv.org/abs/hep-th/9901001v2", "hep-th/9901001v2"),
        ("math.GT/0309136", "math.GT/0309136"),
    ],
)
def test_ids_and_links(text: str, expected: str) -> None:
    assert parse_arxiv_id(text) == expected


@pytest.mark.parametrize("text", ["", "hello", "https://example.com/1706.03762", "1706.037"])
def test_rejects_other_text(text: str) -> None:
    with pytest.raises(ArxivError):
        parse_arxiv_id(text)


def test_atom_metadata() -> None:
    meta = parse_atom(ATOM, "1234.56789")
    assert (meta.title, meta.authors, meta.year, meta.venue) == ("A Small Paper", ["Ada Lovelace"], 2012, "J. Sorting")


@pytest.mark.parametrize("xml", [b"", b'<feed xmlns="http://www.w3.org/2005/Atom"/>'])
def test_atom_without_a_paper(xml: bytes) -> None:
    with pytest.raises(ArxivError):
        parse_atom(xml, "1234.56789")


@pytest.mark.parametrize("response", [httpx2.Response(404), httpx2.Response(200, content=b"<html>")])
async def test_fetch_failures_are_arxiv_errors(response: httpx2.Response) -> None:
    async with httpx2.AsyncClient(transport=httpx2.MockTransport(lambda _: response)) as c:
        with pytest.raises(ArxivError):
            await fetch_pdf("1234.56789", c)
        with pytest.raises(ArxivError):
            await fetch_meta("1234.56789", c)

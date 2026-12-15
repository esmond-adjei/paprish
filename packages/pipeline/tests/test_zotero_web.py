import json

import httpx2
import pytest

from paprish_pipeline.sources import zotero_web as zw
from paprish_pipeline.sources.zotero import ZoteroError
from paprish_pipeline.testing import zotero_org

COLLECTIONS = [
    {"key": "C1", "data": {"key": "C1", "name": "Reading", "parentCollection": False}},
    {"key": "C2", "data": {"key": "C2", "name": "Sorting", "parentCollection": "C1"}},
]


def item(key: str, **data: object) -> dict[str, object]:
    return {"key": key, "data": {"key": key, **data}}


ITEMS = [
    item(
        "P1",
        itemType="journalArticle",
        title="Sorting fast ",
        creators=[
            {"creatorType": "author", "firstName": "Grace", "lastName": "Hopper"},
            {"creatorType": "author", "name": "The Sorting Group"},
            {"creatorType": "editor", "firstName": "Ed", "lastName": "Itor"},
        ],
        date="2019-03-01",
        publicationTitle="Journal of Order",
        url="https://arxiv.org/abs/1706.03762",
        tags=[{"tag": "sorting"}, {"tag": "algorithms"}],
        collections=["C2"],
    ),
    item("A1", itemType="attachment", parentItem="P1", contentType="application/pdf", linkMode="imported_file"),
    item(
        "N1",
        itemType="annotation",
        parentItem="A1",
        annotationType="highlight",
        annotationText="We sort.",
        annotationComment="key",
        annotationColor="#5fb236",
        annotationPosition=json.dumps({"pageIndex": 0, "rects": [[72, 700, 200, 712]]}),
        annotationSortIndex="00000|000001|00080",
    ),
    item("N2", itemType="annotation", parentItem="A1", annotationType="ink", annotationPosition="{}"),
    item("P2", itemType="book", title="Linked only", collections=["C1"]),
    item("A2", itemType="attachment", parentItem="P2", contentType="application/pdf", linkMode="linked_file"),
    item("P3", itemType="note"),
]


def test_the_web_library_reads_as_the_local_one_does() -> None:
    library = zw.to_library(7, COLLECTIONS, ITEMS)
    first, second = library.items
    assert (first.title, first.authors, first.year, first.venue, first.arxiv_id) == (
        "Sorting fast",
        ["Grace Hopper", "The Sorting Group"],
        2019,
        "Journal of Order",
        "1706.03762",
    )
    assert (first.tags, first.collections, first.file, first.has_pdf) == (
        ["algorithms", "sorting"],
        ["Reading / Sorting"],
        "A1",
        True,
    )
    (note,) = first.annotations
    assert (note.kind, note.page_index, note.rects, note.comment) == ("highlight", 0, [(72, 700, 200, 712)], "key")
    assert not second.has_pdf
    counts = {c.name: (c.items, c.with_pdf) for c in library.collections}
    assert counts == {"Reading": (1, 0), "Reading / Sorting": (1, 1)}


async def test_a_key_is_checked_the_library_paged_and_a_pdf_fetched() -> None:
    transport, asked = zotero_org("k" * 24, ITEMS, COLLECTIONS, {"A1": b"%PDF-1.4"})
    async with httpx2.AsyncClient(transport=transport) as c:
        account = await zw.check_key("k" * 24, c)
        assert (account.user_id, account.username, account.files) == (42, "grace", True)
        with pytest.raises(ZoteroError, match="does not know"):
            await zw.check_key("wrong-key", c)
        c.headers["Zotero-API-Key"] = "k" * 24

        library = await zw.read_library("k" * 24, 42, client=c)
        assert [i.key for i in library.items] == ["P1", "P2"]
        asked.clear()
        assert await zw.read_library("k" * 24, 42, cached=library, client=c) is library
        assert asked == ["/users/42/collections"]

        assert await zw.download("k" * 24, 42, library.items[0], c) == b"%PDF-1.4"
        library.items[0].file = "GONE"
        with pytest.raises(ZoteroError, match="no copy"):
            await zw.download("k" * 24, 42, library.items[0], c)


async def test_pages_are_followed_to_the_end(monkeypatch: pytest.MonkeyPatch) -> None:
    many = [item(f"P{i}", itemType="book", title=f"Book {i}") for i in range(7)]
    transport, _ = zotero_org("k" * 24, many, [], {})
    monkeypatch.setattr(zw, "PAGE", 3)
    async with httpx2.AsyncClient(transport=transport) as c:
        library = await zw.read_library("k" * 24, 42, client=c)
    assert len(library.items) == 7

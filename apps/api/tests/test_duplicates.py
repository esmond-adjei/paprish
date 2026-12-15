from datetime import UTC, datetime
from typing import Any

from fastapi.testclient import TestClient

from papergraph import PaperRecord
from paprish_api.papers.duplicates import find_groups
from paprish_api.testing import add, finish, upload
from paprish_pipeline.testing import make_pages

NOW = datetime(2026, 1, 1, tzinfo=UTC)
ADA = ["Ada Lovelace"]


def record(pid: str, title: str, **over: Any) -> PaperRecord:
    return PaperRecord.model_validate(
        {"id": pid, "title": title, "source": "upload", "status": "ready", "created_at": NOW, "updated_at": NOW, **over}
    )


def groups(*papers: PaperRecord, apart: set[tuple[str, str]] | None = None) -> list[tuple[list[str], list[str]]]:
    return [([p.id for p in found], list(why)) for found, why in find_groups(list(papers), apart or set())]


def test_copies_share_an_arxiv_id_a_doi_or_a_title_and_author() -> None:
    assert groups(
        record("a", "Fast Sorts", arxiv_id="1234.5678v1"),
        record("b", "Fast sorts (extended)", doi="https://doi.org/10.48550/arXiv.1234.5678"),
        record("c", "Something else", doi="10.1/X"),
        record("d", "Something other", doi="https://doi.org/10.1/x"),
        record("e", "Naïve Sorting: A Study", authors=ADA),
        record("f", "naive sorting - a study", authors=["Lovelace, A."]),
        record("g", "On its own"),
    ) == [(["a", "b"], ["arxiv"]), (["c", "d"], ["doi"]), (["e", "f"], ["title"])]


def test_a_shared_title_alone_is_not_enough_when_authors_differ_or_it_says_little() -> None:
    title = "Deep sorting of things"
    assert groups(record("a", title, authors=ADA), record("b", title, authors=["Bo"])) == []
    assert groups(record("a", "Lecture notes"), record("b", "Lecture notes")) == []
    assert groups(record("a", title), record("b", title)) != []


def test_pairs_told_apart_stay_apart() -> None:
    a, b, c = (record(i, "Fast sorts", authors=ADA) for i in "abc")
    assert groups(a, b, apart={("a", "b")}) == []
    assert groups(a, b, c, apart={("a", "b"), ("a", "c")}) == [(["b", "c"], ["title"])]


def two(client: TestClient) -> tuple[str, str]:
    """The same paper twice, where the second PDF has a cover page before the text."""
    keep = add(client)
    title = client.get(f"/papers/{keep}").json()["title"]
    other = upload(client, make_pages([["A cover page."], ["Sorting is slow in practice."]])).json()["paper"]["id"]
    finish(client, other)
    client.patch(f"/papers/{other}", json={"title": title, "collections": ["Reading"]})
    return keep, other


def test_merging_moves_what_was_made_and_restoring_takes_it_back(client: TestClient) -> None:
    other, keep = two(client)
    highlight = {"page": 1, "quote": "Sorting is slow in practice.", "comment": "Really?"}
    box = {"page": 1, "x0": 1, "y0": 1, "x1": 9, "y1": 9}
    client.post(f"/papers/{other}/annotations", json={**highlight, "bboxes": [box], "node_id": "n1"})
    client.post(f"/papers/{other}/annotations", json={"page": 1, "quote": "Words only in this copy", "bboxes": [box]})
    said = {"type": "doc", "content": [{"type": "paragraph"}]}
    for pid, text in ((keep, "Mine"), (other, f"Theirs /papers/{other}/notebook/pictures/x.png")):
        client.put(f"/papers/{pid}/notebook", json={"version": 0, "doc": said, "text": text})
    for pid in (keep, other):
        client.post(f"/papers/{pid}/reading", json={"day": "2026-01-01", "pages": {"1": 30}})

    [group] = client.get("/duplicates").json()
    assert group["reasons"] == ["title"]
    # The copy with a map is the better one to keep, but the reader may choose.
    assert [c["paper"]["id"] for c in group["copies"]] == [other, keep]
    assert (group["copies"][0]["highlights"], group["copies"][0]["has_notes"]) == (2, True)

    before = client.get(f"/papers/{keep}").json()
    assert client.post("/duplicates/merge", json={"keep": keep, "others": [other]}).status_code == 200
    assert client.get("/duplicates").json() == []
    found, lost = client.get(f"/papers/{keep}/annotations").json()[::-1]
    assert (found["page"], found["bboxes"][0]["page"], found["node_id"], found["comment"]) == (2, 2, None, "Really?")
    assert (lost["page"], lost["bboxes"]) == (1, [])
    note = client.get(f"/papers/{keep}/notebook").json()
    assert note["text"] == f"Mine\n\n---\n\nTheirs /papers/{keep}/notebook/pictures/x.png"
    assert [b["type"] for b in note["doc"]["content"]] == ["paragraph", "horizontalRule", "paragraph"]
    assert client.get(f"/papers/{keep}/reading?today=2026-01-01").json()["today"] == 60
    assert client.get("/reading/days?since=2026-01-01").json() == [{"day": "2026-01-01", "seconds": 60}]
    assert [(p["id"], p["merged_into"]) for p in client.get("/trash").json()] == [(other, keep)]
    # Adding the merged file again finds the kept paper.
    assert upload(client).json()["paper"]["id"] == keep

    assert client.post(f"/trash/{other}/restore").status_code == 200
    assert client.get(f"/papers/{keep}/annotations").json() == []
    back = client.get(f"/papers/{other}/annotations").json()
    assert [(a["bboxes"], a["node_id"]) for a in back] == [([box], "n1"), ([box], None)]
    assert client.get(f"/papers/{keep}/notebook").json()["text"] == "Mine"
    assert client.get(f"/papers/{keep}/reading?today=2026-01-01").json()["today"] == 30
    after = client.get(f"/papers/{keep}").json()
    assert {**after, "updated_at": 0} == {**before, "updated_at": 0}


def test_merging_fills_in_details_tags_and_folders_and_moves_chats(client: TestClient) -> None:
    keep, other = two(client)
    arxiv = client.post("/papers/arxiv", json={"url": "1234.5678"}).json()["paper"]["id"]
    finish(client, arxiv)
    client.app.state.library.selector.answers["chat"] = "It sorts quickly [s0005]."  # type: ignore[attr-defined]
    client.post(f"/papers/{other}/chat", json={"question": "How fast is it?"})
    [chat] = client.get(f"/papers/{other}/chats").json()
    messages = client.get(f"/papers/{other}/chats/{chat['id']}").json()
    assert messages[1]["citations"][0]["bboxes"]

    merged = client.post("/duplicates/merge", json={"keep": keep, "others": [other, arxiv]}).json()
    assert (merged["arxiv_id"], merged["year"], merged["collections"]) == ("1234.5678", 2012, ["Reading"])
    moved = client.get(f"/papers/{keep}/chats/{chat['id']}").json()
    assert [m["id"] for m in moved] == [m["id"] for m in messages]
    assert moved[1]["citations"][0]["bboxes"] == []
    assert client.post("/papers/arxiv", json={"url": "1234.5678v3"}).json()["paper"]["id"] == keep

    for pid in (arxiv, other):
        assert client.post(f"/trash/{pid}/restore").status_code == 200
    assert client.get(f"/papers/{arxiv}").json()["arxiv_id"] == "1234.5678"
    kept = client.get(f"/papers/{keep}").json()
    assert (kept["arxiv_id"], kept["year"], kept["collections"]) == (None, None, [])
    assert client.get(f"/papers/{keep}/chats").json() == []
    assert client.get(f"/papers/{other}/chats/{chat['id']}").json() == messages


def test_a_merged_copy_deleted_for_good_leaves_its_reading_time(client: TestClient) -> None:
    keep, other = two(client)
    client.post(f"/papers/{other}/reading", json={"day": "2026-01-01", "pages": {"1": 30}})
    client.post("/duplicates/merge", json={"keep": keep, "others": [other]})
    assert client.delete(f"/trash/{other}").status_code == 204
    assert client.get(f"/papers/{keep}/reading?today=2026-01-01").json()["today"] == 30


def test_merge_refuses_itself_and_unknown_papers(client: TestClient) -> None:
    keep, other = two(client)
    assert client.post("/duplicates/merge", json={"keep": keep, "others": [keep]}).status_code == 422
    assert client.post("/duplicates/merge", json={"keep": keep, "others": [other, "nope"]}).status_code == 404
    assert client.get("/trash").json() == []


def test_telling_papers_apart_can_be_taken_back(client: TestClient) -> None:
    both = list(two(client))
    assert client.post("/duplicates/apart", json={"papers": both}).status_code == 204
    assert client.get("/duplicates").json() == []
    assert client.post("/duplicates/apart", json={"papers": both, "apart": False}).status_code == 204
    assert len(client.get("/duplicates").json()) == 1

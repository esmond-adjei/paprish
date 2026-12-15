from fastapi.testclient import TestClient

from paprish_api.testing import add

DOC = {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Sorting"}]}]}


def test_a_paper_has_one_notebook_saved_by_version(client: TestClient) -> None:
    url = f"/papers/{add(client)}/notebook"
    assert client.get(url).json() is None
    made = client.put(url, json={"version": 0, "doc": DOC, "text": "Sorting"}).json()
    assert (made["version"], made["doc"], made["text"]) == (1, DOC, "Sorting")
    assert client.put(url, json={"version": 0, "doc": DOC}).status_code == 409

    saved = client.put(url, json={"version": 1, "title": "Mine", "doc": DOC, "text": "Faster"}).json()
    assert (saved["id"], saved["version"], saved["title"], saved["text"]) == (made["id"], 2, "Mine", "Faster")
    stale = client.put(url, json={"version": 1, "doc": DOC, "text": "Lost"})
    assert stale.status_code == 409
    assert "another window" in stale.json()["detail"]
    assert client.get(url).json()["text"] == "Faster"

    assert client.delete(url).status_code == 204
    assert client.get(url).json() is None
    assert client.delete(url).status_code == 404


def test_notes_need_a_paper_and_go_with_it(client: TestClient) -> None:
    assert client.get("/papers/nope/notebook").status_code == 404
    paper = add(client)
    client.put(f"/papers/{paper}/notebook", json={"version": 0, "doc": DOC})
    assert client.delete(f"/papers/{paper}").status_code in (200, 202, 204)
    assert client.get(f"/papers/{paper}/notebook").status_code == 404

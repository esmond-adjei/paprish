import re

from fastapi.testclient import TestClient

from paprish_api.testing import add, finish, upload
from paprish_pipeline.testing import make_pdf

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


def test_every_notebook_and_highlight_can_be_listed(client: TestClient) -> None:
    first = add(client, build=False)
    second = finish(client, upload(client, make_pdf(["Another paper."])).json()["paper"]["id"])["id"]
    client.put(f"/papers/{first}/notebook", json={"version": 0, "doc": DOC, "text": "One"})
    client.put(f"/papers/{second}/notebook", json={"version": 0, "doc": DOC, "text": "Two"})
    box = {"page": 1, "x0": 1, "y0": 2, "x1": 3, "y1": 4}
    client.post(f"/papers/{second}/annotations", json={"page": 1, "bboxes": [box], "quote": "Hi"})
    assert [n["text"] for n in client.get("/notes").json()] == ["Two", "One"]
    assert [(a["paper_id"], a["quote"]) for a in client.get("/annotations").json()] == [(second, "Hi")]


def test_notes_need_a_paper_and_go_with_it(client: TestClient) -> None:
    assert client.get("/papers/nope/notebook").status_code == 404
    paper = add(client)
    client.put(f"/papers/{paper}/notebook", json={"version": 0, "doc": DOC})
    assert client.delete(f"/papers/{paper}").status_code in (200, 202, 204)
    assert client.get(f"/papers/{paper}/notebook").status_code == 404


def _para(text: str) -> dict[str, object]:
    return {"type": "paragraph", "content": [{"type": "text", "text": text}]}


def test_notes_are_found_by_word_and_by_meaning(client: TestClient) -> None:
    answers = client.app.state.library.selector.answers  # type: ignore[attr-defined]
    ram, sort = re.compile(r"memory|\bram\b", re.I), re.compile("quicksort", re.I)

    # Each topic points its own way, and a query on neither points away from everything.
    def embed(texts: list[str]) -> list[list[float]]:
        return [
            [1.0, 0, 0, 0]
            if ram.search(t)
            else [0, 1.0, 0, 0]
            if sort.search(t)
            else [0, 0, 0, 1.0]
            if t.startswith("Instruct")
            else [0, 0, 1.0, 0]
            for t in texts
        ]

    answers["embed"] = embed
    pid = add(client, build=False)
    quote = {"type": "paperQuote", "attrs": {"quote": "Quicksort wins on small arrays", "page": 2}}
    doc = {"type": "doc", "content": [_para("Ideas"), _para("Merge sort is stable."), quote]}
    client.put(f"/papers/{pid}/notebook", json={"version": 0, "doc": doc, "text": "…"})
    box = {"page": 1, "x0": 1, "y0": 2, "x1": 3, "y1": 4}
    mark = client.post(
        f"/papers/{pid}/annotations",
        json={"page": 1, "bboxes": [box], "quote": "Twice the footprint", "comment": "memory!"},
    ).json()

    hits = client.get("/notes/search", params={"q": "quicksort"}).json()
    assert [(h["kind"], h["block"]) for h in hits] == [("notebook", 2)]
    assert hits[0]["text"] == "Quicksort wins on small arrays"

    hits = client.get("/notes/search", params={"q": "How much RAM?"}).json()
    assert [(h["kind"], h["annotation_id"]) for h in hits] == [("highlight", mark["id"])]
    hits = client.get("/notes/search", params={"q": "quicks"}).json()
    assert [(h["kind"], h["block"]) for h in hits] == [("notebook", 2)]
    assert client.get("/notes/search", params={"q": ""}).status_code == 422


def test_a_long_query_needs_half_its_words_to_match_by_keyword(client: TestClient) -> None:
    pid = add(client, build=False)
    doc = {"type": "doc", "content": [_para("Data drift hurts."), _para("Fusing camera and lidar data works.")]}
    client.put(f"/papers/{pid}/notebook", json={"version": 0, "doc": doc, "text": "…"})
    hits = client.get("/notes/search", params={"q": "fusing camera data quickly"}).json()
    assert [h["block"] for h in hits] == [1]


PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 32


def test_pictures_are_kept_by_content_served_back_and_go_with_the_paper(client: TestClient) -> None:
    pid = add(client, build=False)
    url = f"/papers/{pid}/notebook/pictures"
    made = client.post(url, files={"file": ("cut.png", PNG, "image/png")})
    assert made.status_code == 201
    src = made.json()["src"]
    assert src.startswith(f"{url}/")
    assert src.endswith(".png")
    assert client.post(url, files={"file": ("again.png", PNG, "image/png")}).json()["src"] == src
    got = client.get(src)
    assert (got.status_code, got.headers["content-type"], got.content) == (200, "image/png", PNG)

    lying = client.post(url, files={"file": ("x.png", b"<svg onload=alert(1)>", "image/png")})
    assert lying.status_code == 415
    assert client.get(f"{url}/..%2F..%2Fpaper.pdf").status_code == 404
    assert client.get(f"{url}/0123456789abcdef.png").status_code == 404

    assert client.delete(f"/papers/{pid}").status_code == 204
    assert client.get(src).status_code == 404

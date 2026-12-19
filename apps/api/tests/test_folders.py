from fastapi.testclient import TestClient

from paprish_api.testing import add


def test_folders_hold_papers_and_can_be_made_renamed_moved_and_deleted(client: TestClient) -> None:
    pid = add(client, build=False)
    assert client.get("/folders").json() == []

    assert client.post("/folders", json={"path": " Reading /  Graphs "}).json() == ["Reading", "Reading / Graphs"]
    moved = client.patch(f"/papers/{pid}", json={"collections": ["Reading / Graphs", "Reading / Graphs"]}).json()
    assert moved["collections"] == ["Reading / Graphs"]
    assert client.patch(f"/papers/{pid}", json={"title": "Renamed"}).json()["collections"] == ["Reading / Graphs"]
    assert client.patch(f"/papers/{pid}", json={"collections": ["Reading / "]}).status_code == 422

    renamed = client.patch("/folders", json={"path": "Reading", "to": "Done / Read"}).json()
    assert renamed == ["Done", "Done / Read", "Done / Read / Graphs"]
    assert client.get(f"/papers/{pid}").json()["collections"] == ["Done / Read / Graphs"]
    assert client.patch("/folders", json={"path": "Done", "to": "Done / Inner"}).status_code == 422
    assert client.patch("/folders", json={"path": "Nowhere", "to": "Else"}).status_code == 404

    client.post("/folders", json={"path": "Empty"})
    assert client.delete("/folders", params={"path": "Done / Read"}).json() == ["Done", "Empty"]
    paper = client.get(f"/papers/{pid}").json()
    assert (paper["collections"], paper["title"]) == ([], "Renamed")


def test_a_folder_moved_out_leaves_its_parent_behind(client: TestClient) -> None:
    pid = add(client, build=False)
    client.patch(f"/papers/{pid}", json={"collections": ["Zotero / Agents / Sim"]})
    moved = client.patch("/folders", json={"path": "Zotero / Agents", "to": "Agents"}).json()
    assert moved == ["Agents", "Agents / Sim", "Zotero"]
    assert client.get(f"/papers/{pid}").json()["collections"] == ["Agents / Sim"]


def test_deleting_or_renaming_a_folder_spares_ones_that_only_look_alike(client: TestClient) -> None:
    for path in ("Reading / keep", "reading / other", "a_b / x", "aXb / y", "50% / x", "500 / y"):
        client.post("/folders", json={"path": path})

    client.delete("/folders", params={"path": "Reading"})
    client.delete("/folders", params={"path": "a_b"})
    left = client.patch("/folders", json={"path": "50%", "to": "Half"}).json()
    assert left == ["500", "500 / y", "Half", "Half / x", "aXb", "aXb / y", "reading", "reading / other"]

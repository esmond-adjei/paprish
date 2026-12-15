from fastapi.testclient import TestClient

from paprish_api.config import Settings
from paprish_api.testing import add, finish, upload


def test_a_deleted_paper_waits_in_the_trash_with_all_that_was_made_in_it(client: TestClient) -> None:
    pid = add(client)
    client.patch(f"/papers/{pid}", json={"collections": ["Reading"]})
    client.post(f"/papers/{pid}/annotations", json={"page": 1, "quote": "Hello."})
    client.put(f"/papers/{pid}/notebook", json={"version": 0, "doc": {"type": "doc"}, "text": "Hi"})

    assert client.delete(f"/papers/{pid}").status_code == 204
    assert client.get("/papers").json() == []
    assert client.get(f"/papers/{pid}").status_code == 404
    assert client.delete(f"/papers/{pid}").status_code == 404
    for path in ("/notes", "/annotations", "/folders"):
        assert client.get(path).json() == []
    [gone] = client.get("/trash").json()
    assert (gone["id"], bool(gone["deleted_at"])) == (pid, True)
    assert client.get(f"/trash/{pid}/thumbnail").headers["content-type"] == "image/png"

    back = client.post(f"/trash/{pid}/restore").json()
    assert (back["deleted_at"], back["collections"], back["graph_version"]) == (None, ["Reading"], 1)
    assert client.get("/trash").json() == []
    assert len(client.get(f"/papers/{pid}/annotations").json()) == 1
    assert client.get(f"/papers/{pid}/notebook").json()["text"] == "Hi"
    assert client.post(f"/trash/{pid}/restore").status_code == 404


def test_adding_a_trashed_paper_again_restores_it(client: TestClient) -> None:
    pid = add(client)
    client.delete(f"/papers/{pid}")
    assert upload(client).json()["paper"]["id"] == pid
    assert [p["id"] for p in client.get("/papers").json()] == [pid]


def test_a_paper_stopped_by_its_deletion_goes_on_when_restored(client: TestClient, stuck: str) -> None:
    client.delete(f"/papers/{stuck}")
    assert client.post(f"/trash/{stuck}/restore").status_code == 200
    assert client.get(f"/papers/{stuck}").json()["job_id"]


def test_deleting_for_good_only_takes_papers_in_the_trash(client: TestClient, settings: Settings) -> None:
    pid = add(client)
    assert client.delete(f"/trash/{pid}").status_code == 404
    assert client.delete("/trash").status_code == 204
    assert finish(client, pid)["status"] == "ready"

    client.delete(f"/papers/{pid}")
    assert (settings.data_dir / "papers" / pid).exists()
    assert client.delete("/trash").status_code == 204
    assert client.get("/trash").json() == []
    assert not (settings.data_dir / "papers" / pid).exists()
    assert upload(client).json()["paper"]["id"] != pid

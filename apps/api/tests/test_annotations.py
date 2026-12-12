from fastapi.testclient import TestClient

from paprish_api.testing import add


def test_annotations(client: TestClient) -> None:
    base = f"/papers/{add(client)}/annotations"
    box = {"page": 1, "x0": 1, "y0": 2, "x1": 3, "y1": 4}
    ann = client.post(base, json={"page": 1, "bboxes": [box], "quote": "Hi", "node_id": "g0"}).json()
    assert (ann["color"], ann["bboxes"]) == ("yellow", [box])
    url = f"{base}/{ann['id']}"
    changed = client.patch(url, json={"color": None, "comment": "Why?", "node_id": None}).json()
    assert (changed["color"], changed["comment"], changed["node_id"]) == ("yellow", "Why?", None)
    assert client.get(base).json() == [changed]
    assert client.delete(url).status_code == 204
    assert client.delete(url).status_code == 404

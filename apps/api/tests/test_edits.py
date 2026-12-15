from fastapi.testclient import TestClient

from paprish_api.testing import add


def test_edits_are_kept_apart_from_the_map_and_can_be_undone(client: TestClient) -> None:
    pid = add(client)
    node = client.get(f"/papers/{pid}/graph").json()["nodes"][1]
    body = {
        "label": "My name for it",
        "importance": 0.2,
        "note": "Check the second table",
        "anchor_type": node["type"],
        "anchor_label": node["label"],
        "anchor_sentences": [sid for s in node.get("spans", []) for sid in s.get("sentence_ids", [])],
    }
    saved = client.put(f"/papers/{pid}/edits/{node['id']}", json=body).json()
    assert saved["label"] == "My name for it"
    assert saved["hidden"] is False
    assert client.get(f"/papers/{pid}/graph").json()["nodes"][1]["label"] == node["label"]

    hidden = client.put(f"/papers/{pid}/edits/{node['id']}", json=body | {"hidden": True}).json()
    assert hidden["hidden"] is True
    assert [e["node_id"] for e in client.get(f"/papers/{pid}/edits").json()] == [node["id"]]

    assert client.delete(f"/papers/{pid}/edits/{node['id']}").status_code == 204
    assert client.get(f"/papers/{pid}/edits").json() == []
    assert client.delete(f"/papers/{pid}/edits/{node['id']}").status_code == 404


def test_an_edit_needs_its_anchor(client: TestClient) -> None:
    pid = add(client, build=False)
    assert client.put(f"/papers/{pid}/edits/n1", json={"label": "x"}).status_code == 422


def test_a_chat_answer_can_be_added_as_a_topic(client: TestClient) -> None:
    pid = add(client, build=False)
    span = {"quote": "Sorting is quick.", "page": 2, "sentence_ids": ["s7"], "bboxes": []}
    body = {
        "anchor_type": "",
        "anchor_label": "",
        "anchor_sentences": ["s7"],
        "added": {"label": "How fast?", "summary": "Quick (p. 2).", "spans": [span]},
    }
    saved = client.put(f"/papers/{pid}/edits/yours-m1", json=body).json()
    assert saved["added"]["spans"][0]["quote"] == "Sorting is quick."
    assert client.get(f"/papers/{pid}/edits").json()[0]["added"]["label"] == "How fast?"


def test_the_map_is_reworded_for_a_newcomer_once_per_version(client: TestClient) -> None:
    pid = add(client)
    version = client.get(f"/papers/{pid}").json()["graph_version"]
    assert client.get(f"/papers/{pid}/lens/newcomer?version={version}").json() is None
    answers = client.app.state.library.selector.answers  # type: ignore[attr-defined]
    node = client.get(f"/papers/{pid}/graph").json()["nodes"][1]
    answers["LensOut"] = {"topics": [{"node_id": node["id"], "label": "In plain words", "summary": "Simply put."}]}
    made = client.post(f"/papers/{pid}/lens/newcomer?version={version}").json()
    assert made["topics"] == [{"node_id": node["id"], "label": "In plain words", "summary": "Simply put."}]
    assert client.get(f"/papers/{pid}/lens/newcomer?version={version}").json()["topics"] == made["topics"]
    assert client.post(f"/papers/{pid}/lens/newcomer?version=99").status_code == 404
    assert client.get(f"/papers/{pid}/lens/expert?version={version}").json() is None
    assert client.get(f"/papers/{pid}/lens/child?version={version}").status_code == 422

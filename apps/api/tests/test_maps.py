"""Building maps, and their versions."""

import asyncio
from typing import Any

import pytest
from fastapi.testclient import TestClient

from paprish_api.papers import library as papers_library
from paprish_api.testing import add, finish, upload
from paprish_llm import LLMError
from paprish_pipeline.extract.run import extract_graph
from paprish_pipeline.testing import make_pdf


def test_several_maps_build_in_turn(client: TestClient) -> None:
    first = add(client, build=False)
    second_pdf = make_pdf(["Another paper."])
    second = upload(client, second_pdf).json()["paper"]["id"]
    finish(client, second)
    queued = client.post("/papers/build", json={"ids": [first, second, "missing", first]}).json()
    assert [p["id"] for p in queued] == [first, second]
    assert finish(client, first)["graph_version"] == 1
    assert finish(client, second)["graph_version"] == 1


def test_stopping_a_first_map_leaves_a_readable_paper(client: TestClient) -> None:
    pid = add(client, build=False)
    client.post(f"/papers/{pid}/extract")
    client.post(f"/papers/{pid}/cancel")
    paper = client.get(f"/papers/{pid}").json()
    assert (paper["status"], paper["graph_version"], paper["job_id"]) == ("ready", None, None)


def test_new_map_versions_keep_the_old_ones(client: TestClient) -> None:
    pid = add(client)
    client.post(f"/papers/{pid}/extract")
    assert finish(client, pid)["graph_version"] == 2
    assert [(v["version"], v["model"]) for v in client.get(f"/papers/{pid}/versions").json()] == [
        (2, "fake"),
        (1, "fake"),
    ]
    assert client.get(f"/papers/{pid}/graph", params={"version": 1}).status_code == 200
    assert client.get(f"/papers/{pid}/graph", params={"version": 9}).status_code == 404


def test_building_again_over_a_finished_map_asks_anew_but_a_retry_does_not(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    pid = add(client, build=False)
    asked: list[bool] = []
    extract = extract_graph

    async def fail_second(*args: Any, fresh: bool, **kwargs: Any) -> Any:
        asked.append(fresh)
        if len(asked) == 2:
            raise LLMError("busy")
        return await extract(*args, fresh=fresh, **kwargs)

    monkeypatch.setattr(papers_library, "extract_graph", fail_second)
    for _ in range(3):
        client.post(f"/papers/{pid}/extract")
        finish(client, pid)
    assert asked == [False, True, False]


def test_stopping_a_rebuild_keeps_the_map(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    pid = add(client)

    async def hang(*_: Any, **__: Any) -> Any:
        await asyncio.sleep(60)

    monkeypatch.setattr(papers_library, "extract_graph", hang)
    client.post(f"/papers/{pid}/extract")
    paper = client.post(f"/papers/{pid}/cancel").json()
    assert (paper["status"], paper["graph_version"]) == ("ready", 1)


def test_a_title_is_trimmed_and_cannot_be_blank(client: TestClient) -> None:
    pid = add(client)
    assert client.patch(f"/papers/{pid}", json={"title": " Better title "}).json()["title"] == "Better title"
    assert client.patch(f"/papers/{pid}", json={"title": ""}).status_code == 422

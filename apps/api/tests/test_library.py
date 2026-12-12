import asyncio
import json
import os
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any
from uuid import uuid4

import asyncpg
import pytest
from fastapi.testclient import TestClient

from papergraph import DocModel, Glossary, PaperGraph, Term
from paprish_api import library, main, store
from paprish_api import status as status_routes
from paprish_api import zotero as zotero_routes
from paprish_api.settings import Settings
from paprish_llm import LLMError, ModelSelector
from paprish_pipeline.arxiv import ArxivError, ArxivMeta
from paprish_pipeline.testing import FakeSelector, make_pdf, make_zotero, small_doc, small_paper_answers

SERVER = os.environ.get("PAPRISH_TEST_PG", "postgresql://paprish:paprish@localhost:5434")
PDF = make_pdf(["Hello."])


async def _admin(sql: str) -> None:
    conn = await asyncpg.connect(f"{SERVER}/postgres", timeout=3)
    try:
        await conn.execute(sql)
    finally:
        await conn.close()


@pytest.fixture
def settings(tmp_path: Path) -> Iterator[Settings]:
    """A throwaway database, so tests never touch the real library."""
    name = f"paprish_test_{uuid4().hex[:8]}"
    try:
        asyncio.run(_admin(f"create database {name}"))
    except OSError:
        pytest.skip("Postgres is not running (make up)")
    yield Settings(data_dir=tmp_path, database_url=f"{SERVER}/{name}")
    asyncio.run(_admin(f"drop database {name} with (force)"))


@pytest.fixture
def client(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    async def parse(data: bytes, grobid_url: str) -> DocModel:
        return small_doc()

    async def meta(arxiv_id: str) -> ArxivMeta:
        return ArxivMeta(arxiv_id, "From arXiv", ["Ada Lovelace"], 2012)

    async def pdf(arxiv_id: str) -> bytes:
        return PDF

    monkeypatch.setattr(main, "get_settings", lambda: settings)
    monkeypatch.setattr(library, "parse_pdf", parse)
    monkeypatch.setattr(library, "fetch_meta", meta)
    monkeypatch.setattr(library, "fetch_pdf", pdf)
    monkeypatch.setattr(library, "ModelSelector", lambda: FakeSelector(small_paper_answers()))
    with TestClient(main.create_app()) as c:
        yield c


def _upload(client: TestClient, data: bytes = PDF) -> Any:
    return client.post("/papers", files={"file": ("my_paper.pdf", data, "application/pdf")})


def _finish(client: TestClient, paper_id: str) -> Any:
    """Reading the event stream to its end waits for the job."""
    assert client.get(f"/papers/{paper_id}/events").status_code == 200
    return client.get(f"/papers/{paper_id}").json()


def _add(client: TestClient, *, build: bool = True) -> str:
    paper_id: str = _upload(client).json()["paper"]["id"]
    assert _finish(client, paper_id)["status"] == "ready"
    if build:
        assert client.post(f"/papers/{paper_id}/extract").status_code == 200
        assert _finish(client, paper_id)["graph_version"] == 1
    return paper_id


def test_upload_is_read_now_and_mapped_on_request(client: TestClient) -> None:
    created = _upload(client)
    assert created.status_code == 201
    pid = created.json()["paper"]["id"]
    assert created.json()["paper"]["job_id"] == created.json()["job_id"] is not None
    stream = client.get(f"/papers/{pid}/events").text
    assert '"stage":"parsing"' in stream
    assert '"status":"done"' in stream
    assert '"stage":"extracting"' not in stream

    paper = client.get(f"/papers/{pid}").json()
    assert (paper["status"], paper["title"], paper["graph_version"]) == ("ready", "Small Paper", None)
    assert client.get(f"/papers/{pid}/pdf").content == PDF
    assert DocModel.model_validate(client.get(f"/papers/{pid}/document").json()) == small_doc()
    assert client.get(f"/papers/{pid}/graph").status_code == 404
    assert client.get(f"/papers/{pid}/terms").json() is None

    assert client.post(f"/papers/{pid}/extract").status_code == 200
    assert '"stage":"extracting"' in client.get(f"/papers/{pid}/events").text
    assert client.get(f"/papers/{pid}").json()["graph_version"] == 1
    PaperGraph.model_validate(client.get(f"/papers/{pid}/graph").json())


def test_auto_map_builds_on_add(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    async def down(*_: object) -> Any:
        return []

    monkeypatch.setattr(status_routes, "_choices", down)
    monkeypatch.setattr(status_routes, "_answers", lambda *_: asyncio.sleep(0, False))
    assert client.put("/settings/auto-map", json={"auto_map": True}).json()["auto_map"] is True
    pid = _upload(client).json()["paper"]["id"]
    assert _finish(client, pid)["graph_version"] == 1


def test_several_maps_build_in_turn(client: TestClient) -> None:
    first = _add(client, build=False)
    second_pdf = make_pdf(["Another paper."])
    second = _upload(client, second_pdf).json()["paper"]["id"]
    _finish(client, second)
    queued = client.post("/papers/build", json={"ids": [first, second, "missing", first]}).json()
    assert [p["id"] for p in queued] == [first, second]
    assert _finish(client, first)["graph_version"] == 1
    assert _finish(client, second)["graph_version"] == 1


def test_stopping_a_first_map_leaves_a_readable_paper(client: TestClient) -> None:
    pid = _add(client, build=False)
    client.post(f"/papers/{pid}/extract")
    client.post(f"/papers/{pid}/cancel")
    paper = client.get(f"/papers/{pid}").json()
    assert (paper["status"], paper["graph_version"], paper["job_id"]) == ("ready", None, None)


def test_same_file_is_added_once(client: TestClient) -> None:
    pid = _add(client)
    again = _upload(client).json()
    assert (again["paper"]["id"], again["job_id"]) == (pid, None)


def test_bad_input_is_rejected(client: TestClient) -> None:
    assert _upload(client, b"not a pdf").status_code == 422
    assert client.post("/papers/arxiv", json={"url": "https://example.com"}).status_code == 422
    for path in ("", "/pdf", "/document", "/graph", "/events", "/annotations"):
        assert client.get(f"/papers/missing{path}").status_code == 404
    assert client.get("/papers").json() == []


def test_arxiv_link_ignores_version_when_matching(client: TestClient) -> None:
    pid = client.post("/papers/arxiv", json={"url": "https://arxiv.org/abs/hep-th/9901001v2"}).json()["paper"]["id"]
    assert _finish(client, pid)["title"] == "From arXiv"
    for url in ("hep-th/9901001", "https://arxiv.org/pdf/hep-th/9901001v3"):
        assert client.post("/papers/arxiv", json={"url": url}).json()["paper"]["id"] == pid


def test_arxiv_copy_of_an_uploaded_file(client: TestClient) -> None:
    _add(client)
    pid = client.post("/papers/arxiv", json={"url": "1234.56789"}).json()["paper"]["id"]
    assert _finish(client, pid)["status"] == "ready"


def test_arxiv_details_are_optional_but_the_pdf_is_not(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    async def down(arxiv_id: str) -> Any:
        raise ArxivError("arXiv is down")

    async def pdf(arxiv_id: str) -> bytes:
        return PDF

    monkeypatch.setattr(library, "fetch_meta", down)
    monkeypatch.setattr(library, "fetch_pdf", down)
    pid = client.post("/papers/arxiv", json={"url": "1234.56789"}).json()["paper"]["id"]
    paper = _finish(client, pid)
    assert (paper["status"], paper["error"]) == ("failed", "arXiv is down")

    monkeypatch.setattr(library, "fetch_pdf", pdf)
    assert client.post(f"/papers/{pid}/retry").json()["job_id"]
    paper = _finish(client, pid)
    assert (paper["status"], paper["error"]) == ("ready", None)


def test_new_map_versions_keep_the_old_ones(client: TestClient) -> None:
    pid = _add(client)
    client.post(f"/papers/{pid}/extract")
    assert _finish(client, pid)["graph_version"] == 2
    assert client.get(f"/papers/{pid}/graph", params={"version": 1}).status_code == 200
    assert client.get(f"/papers/{pid}/graph", params={"version": 9}).status_code == 404


def test_annotations(client: TestClient) -> None:
    base = f"/papers/{_add(client)}/annotations"
    box = {"page": 1, "x0": 1, "y0": 2, "x1": 3, "y1": 4}
    ann = client.post(base, json={"page": 1, "bboxes": [box], "quote": "Hi", "node_id": "g0"}).json()
    assert (ann["color"], ann["bboxes"]) == ("yellow", [box])
    url = f"{base}/{ann['id']}"
    changed = client.patch(url, json={"color": None, "comment": "Why?", "node_id": None}).json()
    assert (changed["color"], changed["comment"], changed["node_id"]) == ("yellow", "Why?", None)
    assert client.get(base).json() == [changed]
    assert client.delete(url).status_code == 204
    assert client.delete(url).status_code == 404


def test_view_state_and_delete(client: TestClient, settings: Settings) -> None:
    pid = _add(client)
    assert client.get(f"/papers/{pid}/views/mind").json() == {}
    client.put(f"/papers/{pid}/views/mind", json={"zoom": 2})
    assert client.get(f"/papers/{pid}/views/mind").json() == {"zoom": 2}
    assert client.delete(f"/papers/{pid}").status_code == 204
    assert client.get("/papers").json() == []
    assert not (settings.data_dir / "papers" / pid).exists()


def test_search(client: TestClient) -> None:
    _add(client)
    assert len(client.get("/papers", params={"q": "small"}).json()) == 1
    assert client.get("/papers", params={"q": "penguin"}).json() == []


def test_interrupted_paper_resumes_on_start(client: TestClient, settings: Settings) -> None:
    pid = _add(client)

    async def interrupt() -> None:
        conn = await asyncpg.connect(settings.database_url)
        await conn.execute("delete from graphs")
        await conn.execute("update papers set status = 'extracting'")
        await conn.close()

    asyncio.run(interrupt())
    with TestClient(main.create_app()) as restarted:
        assert _finish(restarted, pid)["status"] == "ready"
        assert restarted.get(f"/papers/{pid}/graph").status_code == 200


def test_sample_is_seeded_with_highlight_boxes(
    settings: Settings, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    async def parse(data: bytes, grobid_url: str) -> DocModel:
        return small_doc()

    (tmp_path / "samples").mkdir()
    (tmp_path / "samples" / "1706.03762v7.pdf").write_bytes(PDF)
    monkeypatch.setattr(main, "get_settings", lambda: settings)
    monkeypatch.setattr(library, "parse_pdf", parse)
    with TestClient(main.create_app()) as c:
        assert _finish(c, "sample")["status"] == "ready"
        assert c.get("/papers/sample/graph").json()["provenance"]["hand_built"] is True


@pytest.fixture
def stuck(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> str:
    """A paper whose parse never finishes."""

    async def hang(data: bytes, grobid_url: str) -> DocModel:
        await asyncio.sleep(60)
        raise AssertionError

    monkeypatch.setattr(library, "parse_pdf", hang)
    paper_id: str = _upload(client).json()["paper"]["id"]
    return paper_id


def test_stop_a_running_paper(client: TestClient, stuck: str) -> None:
    paper = client.post(f"/papers/{stuck}/cancel").json()
    assert (paper["status"], paper["error"], paper["job_id"]) == ("failed", "Stopped", None)


def test_delete_a_running_paper(client: TestClient, stuck: str) -> None:
    assert client.delete(f"/papers/{stuck}").status_code == 204
    assert client.get("/papers").json() == []


def test_stopping_a_rebuild_keeps_the_map(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    pid = _add(client)

    async def hang(*_: Any) -> Any:
        await asyncio.sleep(60)

    monkeypatch.setattr(library, "extract_graph", hang)
    client.post(f"/papers/{pid}/extract")
    paper = client.post(f"/papers/{pid}/cancel").json()
    assert (paper["status"], paper["graph_version"]) == ("ready", 1)


def test_rename_and_versions(client: TestClient) -> None:
    pid = _add(client)
    assert client.patch(f"/papers/{pid}", json={"title": " Better title "}).json()["title"] == "Better title"
    assert client.patch(f"/papers/{pid}", json={"title": ""}).status_code == 422
    versions = client.get(f"/papers/{pid}/versions").json()
    assert [(v["version"], v["model"]) for v in versions] == [(1, "fake")]


def test_model_choice_survives_a_restart(
    settings: Settings, client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def choices(*_: Any) -> list[Any]:
        return []

    async def down(*_: Any) -> bool:
        return False

    monkeypatch.setattr(library, "ModelSelector", ModelSelector)
    monkeypatch.setattr(status_routes, "_choices", choices)
    monkeypatch.setattr(status_routes, "_answers", down)
    assert client.put("/settings/model", json={"model": "nowhere:x"}).status_code == 422
    assert client.put("/settings/model", json={"model": "local:other"}).json()["model"] == "local:other"
    with TestClient(main.create_app()) as restarted:
        body = restarted.get("/status").json()
    assert (body["model"], body["model_ready"], body["database"], body["parser"]) == ("local:other", False, True, False)


def test_library_opens_once_the_database_is_up(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    connect, calls = store.connect, 0

    async def late(url: str) -> Any:
        nonlocal calls
        calls += 1
        if calls < 3:
            raise ConnectionRefusedError
        return await connect(url)

    monkeypatch.setattr(main, "get_settings", lambda: settings)
    monkeypatch.setattr(main, "RETRY_SECONDS", 0.02)
    monkeypatch.setattr(store, "connect", late)
    with TestClient(main.create_app()) as c:
        assert c.get("/papers").status_code == 503
        deadline = time.monotonic() + 5
        while c.get("/papers").status_code != 200:
            assert time.monotonic() < deadline
            time.sleep(0.02)


def test_terms_come_with_a_new_paper_and_can_be_found_again(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    pid = _add(client)
    assert [t["term"] for t in client.get(f"/papers/{pid}/terms").json()["terms"]] == ["Sorting"]

    async def other(*_: Any) -> Glossary:
        return Glossary(terms=[Term(term="Memory", forms=["memory"], meaning="Space.")])

    monkeypatch.setattr(library, "extract_terms", other)
    assert client.post(f"/papers/{pid}/terms").json()["terms"][0]["term"] == "Memory"
    assert client.get(f"/papers/{pid}/terms").json()["terms"][0]["term"] == "Memory"


def test_a_failed_terms_pass_does_not_fail_the_paper(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    async def fail(*_: Any) -> Any:
        raise LLMError("no")

    monkeypatch.setattr(library, "extract_terms", fail)
    pid = _add(client)
    assert client.get(f"/papers/{pid}/terms").json() is None
    assert client.post(f"/papers/{pid}/terms").status_code == 502


def test_terms_need_a_parsed_paper(client: TestClient, stuck: str) -> None:
    assert client.post(f"/papers/{stuck}/terms").status_code == 409


def test_zotero_import_brings_papers_highlights_and_skips_repeats(
    client: TestClient, settings: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    folder = make_zotero(
        tmp_path / "Zotero",
        [
            {
                "title": "From Zotero",
                "authors": ["Grace Hopper"],
                "tags": ["compilers"],
                "collection": "Reading",
                "pdf": make_pdf(["Zotero paper."]),
                "annotations": [
                    {
                        "text": "Zotero paper.",
                        "comment": "key line",
                        "color": "#5fb236",
                        "position": {"pageIndex": 0, "rects": [[72, 700, 200, 712]]},
                    }
                ],
            },
            {"title": "Elsewhere", "collection": "Other", "pdf": make_pdf(["Other paper."])},
            {"title": "Only a reference", "collection": "Reading"},
        ],
    )
    monkeypatch.setattr(zotero_routes, "get_settings", lambda: settings.model_copy(update={"zotero_dir": folder}))
    status_now = client.get("/zotero").json()
    assert (status_now["found"], status_now["with_pdf"], status_now["without_pdf"]) == (True, 2, 1)
    reading = next(c["key"] for c in status_now["collections"] if c["name"] == "Reading")

    result = client.post("/zotero/import", json={"collections": [reading]}).json()
    assert result == {"added": 1, "skipped": 0, "without_pdf": 1, "annotations": 1, "failed": []}
    paper = next(p for p in client.get("/papers").json() if p["source"] == "zotero")
    assert (paper["title"], paper["tags"], paper["collections"]) == ("From Zotero", ["compilers"], ["Reading"])
    done = _finish(client, paper["id"])
    assert (done["status"], done["graph_version"]) == ("ready", None)

    (note,) = client.get(f"/papers/{paper['id']}/annotations").json()
    assert (note["color"], note["comment"], note["quote"]) == ("green", "key line", "Zotero paper.")
    box = note["bboxes"][0]
    assert (box["page"], box["x0"], box["y0"], box["y1"]) == (1, 72, 792 - 712, 792 - 700)

    again = client.post("/zotero/import", json={}).json()
    assert (again["added"], again["skipped"]) == (1, 1)
    assert client.get("/zotero").json()["imported"] == 2


def test_zotero_missing_is_reported(
    client: TestClient, settings: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(
        zotero_routes, "get_settings", lambda: settings.model_copy(update={"zotero_dir": tmp_path / "none"})
    )
    assert client.get("/zotero").json()["found"] is False
    assert client.post("/zotero/import", json={}).status_code == 422


def test_the_zotero_folder_can_be_chosen_changed_and_reset(
    client: TestClient, settings: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(
        zotero_routes, "get_settings", lambda: settings.model_copy(update={"zotero_dir": tmp_path / "none"})
    )
    first = make_zotero(tmp_path / "First", [{"title": "One", "pdf": make_pdf(["One."])}])
    second = make_zotero(
        tmp_path / "Second",
        [{"title": "Two", "pdf": make_pdf(["Two."])}, {"title": "Three", "pdf": make_pdf(["Three."])}],
    )
    assert client.get("/zotero").json()["found"] is False

    chosen = client.put("/zotero/folder", json={"path": str(first / "zotero.sqlite")}).json()
    assert (chosen["found"], chosen["path"], chosen["with_pdf"]) == (True, str(first.resolve()), 1)
    assert chosen["default_path"] == str(tmp_path / "none")

    assert client.put("/zotero/folder", json={"path": str(second)}).json()["with_pdf"] == 2
    assert client.get("/zotero").json()["path"] == str(second.resolve())
    assert client.post("/zotero/import", json={}).json()["added"] == 2

    refused = client.put("/zotero/folder", json={"path": str(tmp_path / "typo")})
    assert refused.status_code == 422
    assert "zotero.sqlite" in refused.json()["detail"]
    assert client.get("/zotero").json()["path"] == str(second.resolve())

    assert client.delete("/zotero/folder").json()["path"] == str(tmp_path / "none")
    assert client.get("/zotero").json()["found"] is False


def _events(text: str) -> list[dict[str, Any]]:
    return [json.loads(line[5:]) for line in text.splitlines() if line.startswith("data:")]


def test_chat_streams_an_answer_with_checked_citations_and_keeps_the_conversation(client: TestClient) -> None:
    pid = _add(client, build=False)
    answers = client.app.state.library.selector.answers  # type: ignore[attr-defined]
    answers["chat"] = "It sorts quickly [s0005], but not [s9999].\n\nBeyond the paper: heaps are old [s0006]."

    sent = _events(client.post(f"/papers/{pid}/chat", json={"question": "How fast is it?"}).text)
    assert sent[0]["kind"] == "question"
    assert sent[0]["message"]["content"] == "How fast is it?"
    assert "".join(e["text"] for e in sent if e["kind"] == "text") == answers["chat"]
    answer = sent[-1]["message"]
    assert sent[-1]["kind"] == "answer"
    assert answer["content"] == "It sorts quickly [s0005], but not.\n\nBeyond the paper: heaps are old."
    assert [c["sentence_id"] for c in answer["citations"]] == ["s0005"]
    assert answer["citations"][0]["quote"]
    assert answer["model"]

    answers["chat"] = "Twice the memory [s0006]."
    body = {"question": "Any cost?", "context_kind": "selection", "context": "Uses twice the memory."}
    assert _events(client.post(f"/papers/{pid}/chat", json=body).text)[-1]["kind"] == "answer"
    asked = answers["chat_requests"][-1]
    assert [t.role for t in asked.turns] == ["user", "assistant", "user"]
    assert "Uses twice the memory." in asked.turns[-1].content
    assert asked.document.startswith("TITLE:")

    saved = client.get(f"/papers/{pid}/chat").json()
    assert [m["role"] for m in saved] == ["user", "assistant", "user", "assistant"]
    assert saved[2]["context"] == "Uses twice the memory."
    assert client.delete(f"/papers/{pid}/chat").status_code == 204
    assert client.get(f"/papers/{pid}/chat").json() == []


def test_chat_streams_the_models_reasoning_first_and_saves_it_with_the_answer(client: TestClient) -> None:
    pid = _add(client, build=False)
    answers = client.app.state.library.selector.answers  # type: ignore[attr-defined]
    answers["chat"] = "It sorts quickly [s0005]."
    answers["chat_thinking"] = "They ask about speed; s0005 covers it."

    sent = _events(client.post(f"/papers/{pid}/chat", json={"question": "How fast?"}).text)
    kinds = [e["kind"] for e in sent]
    assert kinds.index("thinking") < kinds.index("text")
    assert "".join(e["text"] for e in sent if e["kind"] == "thinking") == answers["chat_thinking"]
    assert sent[-1]["message"]["thinking"] == answers["chat_thinking"]
    assert sent[-1]["message"]["content"] == "It sorts quickly [s0005]."
    assert client.get(f"/papers/{pid}/chat").json()[-1]["thinking"] == answers["chat_thinking"]


def test_a_failed_answer_leaves_no_question_behind(client: TestClient) -> None:
    pid = _add(client, build=False)
    client.app.state.library.selector.answers["chat"] = LLMError("offline")  # type: ignore[attr-defined]
    sent = _events(client.post(f"/papers/{pid}/chat", json={"question": "Hello?"}).text)
    assert [e["kind"] for e in sent] == ["question", "error"]
    assert "offline" in sent[-1]["text"]
    assert client.get(f"/papers/{pid}/chat").json() == []


def test_chat_needs_a_parsed_paper(client: TestClient, stuck: str) -> None:
    assert client.post(f"/papers/{stuck}/chat", json={"question": "Hello?"}).status_code == 409


def test_folders_hold_papers_and_can_be_made_renamed_moved_and_deleted(client: TestClient) -> None:
    pid = _add(client, build=False)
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

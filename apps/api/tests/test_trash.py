import asyncio
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import pytest
from fastapi.testclient import TestClient

from papergraph import ChatAsk, DocModel
from paprish_api.cards import decks
from paprish_api.config import Settings
from paprish_api.papers import library as papers_library
from paprish_api.papers import vectors
from paprish_api.runs import StoppedError
from paprish_api.testing import add, finish, upload
from paprish_llm import ModelSelector
from paprish_pipeline.meaning import Vectors
from paprish_pipeline.testing import make_pdf, small_doc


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


def test_deleting_a_paper_stops_all_work_on_it(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    pid = add(client)
    app: Any = client.app
    library, turns = app.state.library, app.state.turns

    async def hang(*_: Any, **__: Any) -> Any:
        await asyncio.sleep(60)

    for module, name in ((papers_library, "extract_terms"), (papers_library, "reword"), (decks, "write_cards")):
        monkeypatch.setattr(module, name, hang)
    monkeypatch.setattr(vectors.meaning, "embed_document", hang)
    library.selector.answers.update(chat="Slow.", chat_delay=60)

    async def run() -> tuple[list[Any], Any, Any]:
        waiting = asyncio.gather(
            library.find_terms(pid),
            library.make_lens(pid, 1, "newcomer"),
            library.decks.write(pid),
            return_exceptions=True,
        )
        turn = await turns.ask(pid, small_doc(), ChatAsk(question="How fast?"))
        embedding = library.vectors.embed(pid)
        await asyncio.sleep(0.05)
        async with asyncio.timeout(5):
            await library.delete(pid)
            return await waiting, turn.task, embedding

    assert client.portal is not None
    waited, answer, embedding = client.portal.call(run)
    assert [type(w) for w in waited] == [StoppedError] * 3
    assert answer.done()
    assert embedding.cancelled()


def test_a_request_whose_paper_is_deleted_hears_that_it_was_stopped(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    pid = add(client)
    asked = asyncio.Event()

    async def hang(*_: Any) -> Any:
        asked.set()
        await asyncio.sleep(60)

    monkeypatch.setattr(papers_library, "extract_terms", hang)
    assert client.portal is not None
    with ThreadPoolExecutor() as threads:
        answer = threads.submit(client.post, f"/papers/{pid}/terms")
        client.portal.call(asked.wait)
        client.delete(f"/papers/{pid}")
        assert answer.result(5).status_code == 409


def test_vectors_are_never_written_after_a_paper_is_deleted_for_good(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    pid = add(client, build=False)
    library = client.app.state.library  # type: ignore[attr-defined]
    library.selector.answers["embed"] = lambda texts: [[1.0, 0.0] for _ in texts]
    save = vectors.meaning.save

    def slow(*args: Any) -> None:
        time.sleep(0.1)
        save(*args)

    monkeypatch.setattr(vectors.meaning, "save", slow)

    async def run() -> None:
        library.vectors.embed(pid)
        await asyncio.sleep(0.05)
        await library.delete(pid)
        await library.purge(pid)
        await asyncio.sleep(0.2)

    assert client.portal is not None
    client.portal.call(run)
    assert not library.vectors.path(pid).exists()


def test_deleting_a_paper_being_embedded_leaves_the_others_their_turn(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    second = add(client, build=False)
    first = upload(client, make_pdf(["Another paper."])).json()["paper"]["id"]
    finish(client, first)
    library = client.app.state.library  # type: ignore[attr-defined]
    library.selector.answers["embed"] = lambda texts: [[1.0, 0.0] for _ in texts]
    embed, held = vectors.meaning.embed_document, asyncio.Event()

    async def hold_the_first(doc: DocModel, selector: ModelSelector) -> Vectors:
        if not held.is_set():
            held.set()
            await asyncio.sleep(60)
        return await embed(doc, selector)

    monkeypatch.setattr(vectors.meaning, "embed_document", hold_the_first)

    async def delete_the_first() -> None:
        library.vectors.embed_missing()
        await held.wait()
        await library.delete(first)

    def wait_for(pid: str) -> None:
        deadline = time.monotonic() + 5
        while not library.vectors.path(pid).exists():
            assert time.monotonic() < deadline
            time.sleep(0.02)

    assert client.portal is not None
    client.portal.call(delete_the_first)
    wait_for(second)
    client.post(f"/trash/{first}/restore")
    wait_for(first)

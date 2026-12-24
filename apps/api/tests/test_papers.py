"""Adding papers, reading them, and their jobs."""

import asyncio
import threading
import time
import tracemalloc
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from papergraph import DocModel, Glossary, PaperGraph, Term
from paprish_api import db, main
from paprish_api.config import Settings
from paprish_api.db import create_engine
from paprish_api.papers import library as papers_library
from paprish_api.papers.library import WAITING_TO_READ
from paprish_api.testing import PDF, add, finish, upload
from paprish_llm import LLMError
from paprish_pipeline.sources.arxiv import ArxivError, ArxivMeta
from paprish_pipeline.sources.lookup import DetailsLookupError, Found
from paprish_pipeline.testing import FakeSelector, make_pdf, small_doc


def test_upload_is_read_now_and_mapped_on_request(client: TestClient) -> None:
    created = upload(client)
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

    built = client.post(f"/papers/{pid}/extract")
    # The reply already shows the build under way, before the job's first step.
    assert built.json()["paper"]["status"] == "extracting"
    assert '"stage":"extracting"' in client.get(f"/papers/{pid}/events").text
    assert client.get(f"/papers/{pid}").json()["graph_version"] == 1
    # The draft is filled in where it stands rather than becoming a version of its own.
    assert [v["version"] for v in client.get(f"/papers/{pid}/versions").json()] == [1]
    assert PaperGraph.model_validate(client.get(f"/papers/{pid}/graph").json()).provenance.draft is False


FOUND = Found(
    title="Found Title",
    authors=["Grace Hopper"],
    year=2020,
    venue="Journal of Order",
    abstract="We sort fast.",
    arxiv_id="2001.00001",
    doi="10.1/sorted",
)


def test_upload_details_come_from_a_quick_lookup_before_the_read(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def found(data: bytes) -> Found:
        return FOUND

    monkeypatch.setattr(papers_library, "lookup", found)
    pid = upload(client).json()["paper"]["id"]
    assert "Looking up details" in client.get(f"/papers/{pid}/events").text
    paper = client.get(f"/papers/{pid}").json()
    assert (paper["title"], paper["authors"], paper["year"], paper["venue"]) == (
        "Found Title",
        ["Grace Hopper"],
        2020,
        "Journal of Order",
    )
    assert (paper["abstract"], paper["doi"], paper["arxiv_id"]) == ("We sort fast.", "10.1/sorted", "2001.00001")


def test_a_failed_lookup_falls_back_to_the_full_read(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    async def fails(data: bytes) -> Found:
        raise DetailsLookupError("Crossref is down")

    monkeypatch.setattr(papers_library, "lookup", fails)
    paper = finish(client, upload(client).json()["paper"]["id"])
    assert (paper["status"], paper["title"], paper["doi"]) == ("ready", "Small Paper", None)


def test_a_looked_up_arxiv_id_already_in_the_library_is_not_taken(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    first = client.post("/papers/arxiv", json={"url": "2001.00001"}).json()["paper"]["id"]
    finish(client, first)

    async def found(data: bytes) -> Found:
        return FOUND

    monkeypatch.setattr(papers_library, "lookup", found)
    paper = finish(client, upload(client, make_pdf(["Another copy."])).json()["paper"]["id"])
    assert (paper["status"], paper["title"], paper["arxiv_id"]) == ("ready", "Found Title", None)


@pytest.mark.parametrize("source", ["the PDF", "a lookup", "arXiv"])
def test_a_rename_made_while_the_paper_is_read_is_kept(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, source: str
) -> None:
    renamed = threading.Event()

    async def until_renamed(found: Any) -> Any:
        await asyncio.to_thread(renamed.wait, 5)
        return found

    if source == "the PDF":
        monkeypatch.setattr(papers_library, "parse_pdf", lambda *_: until_renamed(small_doc()))
    elif source == "a lookup":
        monkeypatch.setattr(papers_library, "lookup", lambda _: until_renamed(FOUND))
    else:
        meta = ArxivMeta("2001.00001", "From arXiv", ["Ada Lovelace"], 2012)
        monkeypatch.setattr(papers_library, "fetch_meta", lambda _: until_renamed(meta))
    added = client.post("/papers/arxiv", json={"url": "2001.00001"}) if source == "arXiv" else upload(client)
    pid = added.json()["paper"]["id"]
    client.patch(f"/papers/{pid}", json={"title": "Mine"})
    renamed.set()
    paper = finish(client, pid)
    assert (paper["status"], paper["title"]) == ("ready", "Mine")
    assert paper["authors"]


def test_same_file_is_added_once(client: TestClient) -> None:
    pid = add(client)
    again = upload(client).json()
    assert (again["paper"]["id"], again["job_id"]) == (pid, None)


def test_the_same_paper_added_twice_at_once_is_added_once(client: TestClient) -> None:
    library, portal = client.app.state.library, client.portal  # type: ignore[attr-defined]
    assert portal is not None

    async def twice(add: Any) -> set[str]:
        return {c.paper.id for c in await asyncio.gather(add(), add())}

    assert len(portal.call(twice, lambda: library.add_upload(PDF, "a.pdf"))) == 1
    assert len(portal.call(twice, lambda: library.add_arxiv("2001.00001"))) == 1


def test_thumbnail_is_the_first_page_as_a_png(client: TestClient) -> None:
    pid = add(client)
    first = client.get(f"/papers/{pid}/thumbnail")
    assert (first.status_code, first.headers["content-type"]) == (200, "image/png")
    assert first.content.startswith(b"\x89PNG")
    assert client.get(f"/papers/{pid}/thumbnail").content == first.content


def test_any_page_can_be_previewed_and_one_past_the_end_is_refused(client: TestClient) -> None:
    pid = add(client)
    page = client.get(f"/papers/{pid}/pages/1")
    assert (page.status_code, page.headers["content-type"]) == (200, "image/png")
    assert len(page.content) > len(client.get(f"/papers/{pid}/thumbnail").content)
    assert client.get(f"/papers/{pid}/pages/9").status_code == 422
    assert client.get(f"/papers/{pid}/pages/0").status_code == 422


def test_bad_input_is_rejected(client: TestClient) -> None:
    assert upload(client, b"not a pdf").status_code == 422
    assert client.post("/papers/arxiv", json={"url": "https://example.com"}).status_code == 422
    for path in ("", "/pdf", "/thumbnail", "/pages/1", "/document", "/graph", "/events", "/annotations"):
        assert client.get(f"/papers/missing{path}").status_code == 404
    assert client.get("/papers").json() == []


def test_arxiv_link_ignores_version_when_matching(client: TestClient) -> None:
    pid = client.post("/papers/arxiv", json={"url": "https://arxiv.org/abs/hep-th/9901001v2"}).json()["paper"]["id"]
    assert finish(client, pid)["title"] == "From arXiv"
    for url in ("hep-th/9901001", "https://arxiv.org/pdf/hep-th/9901001v3"):
        assert client.post("/papers/arxiv", json={"url": url}).json()["paper"]["id"] == pid


def test_arxiv_copy_of_an_uploaded_file(client: TestClient) -> None:
    add(client)
    pid = client.post("/papers/arxiv", json={"url": "1234.56789"}).json()["paper"]["id"]
    assert finish(client, pid)["status"] == "ready"


def test_arxiv_details_are_optional_but_the_pdf_is_not(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    async def down(arxiv_id: str) -> Any:
        raise ArxivError("arXiv is down")

    async def pdf(arxiv_id: str) -> bytes:
        return PDF

    async def meta(arxiv_id: str) -> ArxivMeta:
        return ArxivMeta(arxiv_id, "From arXiv", ["Ada Lovelace"], 2012)

    monkeypatch.setattr(papers_library, "fetch_meta", down)
    monkeypatch.setattr(papers_library, "fetch_pdf", down)
    pid = client.post("/papers/arxiv", json={"url": "1234.56789"}).json()["paper"]["id"]
    paper = finish(client, pid)
    assert (paper["status"], paper["error"]) == ("failed", "arXiv is down")

    monkeypatch.setattr(papers_library, "fetch_pdf", pdf)
    monkeypatch.setattr(papers_library, "fetch_meta", meta)
    client.patch(f"/papers/{pid}", json={"title": "Mine"})
    assert client.post(f"/papers/{pid}/retry").json()["job_id"]
    paper = finish(client, pid)
    assert (paper["status"], paper["error"], paper["title"]) == ("ready", None, "Mine")


def test_search_ignores_case_in_any_alphabet(client: TestClient) -> None:
    pid = add(client)
    assert len(client.get("/papers", params={"q": "small"}).json()) == 1
    assert client.get("/papers", params={"q": "penguin"}).json() == []

    client.patch(f"/papers/{pid}", json={"title": "Émile on Über-Graphen"})
    for q in ("über", "ÜBER", "émile"):
        assert len(client.get("/papers", params={"q": q}).json()) == 1, q


def _run_sql(settings: Settings, *statements: str) -> None:
    async def run() -> None:
        engine = create_engine(settings.database_url)
        async with engine.begin() as conn:
            for sql in statements:
                await conn.execute(text(sql))
        await engine.dispose()

    asyncio.run(run())


def test_interrupted_paper_resumes_on_start(client: TestClient, settings: Settings) -> None:
    pid = add(client)
    _run_sql(settings, "delete from graphs", "update papers set status = 'extracting'")
    with TestClient(main.create_app()) as restarted:
        assert finish(restarted, pid)["status"] == "ready"
        assert restarted.get(f"/papers/{pid}/graph").status_code == 200


def _put_sample(settings: Settings) -> None:
    folder = settings.data_dir / "samples"
    folder.mkdir()
    (folder / "1706.03762v7.pdf").write_bytes(PDF)


def test_sample_is_seeded_with_highlight_boxes(client: TestClient, settings: Settings) -> None:
    _put_sample(settings)
    with TestClient(main.create_app()) as c:
        assert finish(c, "sample")["status"] == "ready"
        assert c.get("/papers/sample/graph").json()["provenance"]["hand_built"] is True


@pytest.mark.parametrize("kept", ["none", "same file", "merged into"])
def test_a_sample_deleted_for_good_stays_away_and_never_keeps_the_library_shut(
    client: TestClient, settings: Settings, kept: str
) -> None:
    _put_sample(settings)
    mine = []
    with TestClient(main.create_app()) as c:
        finish(c, "sample")
        if kept == "merged into":
            mine = [upload(c, make_pdf(["Another copy."])).json()["paper"]["id"]]
            finish(c, mine[0])
            assert c.post("/duplicates/merge", json={"keep": mine[0], "others": ["sample"]}).status_code == 200
        else:
            c.delete("/papers/sample")
        assert c.delete("/trash").status_code == 204
        if kept == "same file":
            mine = [upload(c).json()["paper"]["id"]]
    for _ in range(2):
        with TestClient(main.create_app()) as c:
            assert [p["id"] for p in c.get("/papers").json()] == mine
        # A library from before the choice was remembered finds the reader's own copy instead.
        if mine:
            _run_sql(settings, "delete from settings")


def test_a_sample_that_cannot_be_added_leaves_the_library_open(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def fail(*_: Any) -> None:
        raise ValueError

    monkeypatch.setattr(main, "seed_sample", fail)
    with TestClient(main.create_app()) as c:
        assert c.get("/papers").status_code == 200


def test_a_running_paper_can_be_stopped_and_deleted(client: TestClient, stuck: str) -> None:
    paper = client.post(f"/papers/{stuck}/cancel").json()
    assert (paper["status"], paper["error"], paper["job_id"]) == ("failed", "Stopped", None)
    assert client.delete(f"/papers/{stuck}").status_code == 204
    assert client.get("/papers").json() == []


def test_library_opens_once_the_database_is_up(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    connect, calls = db.connect, 0

    async def late(url: str) -> Any:
        nonlocal calls
        calls += 1
        if calls < 3:
            raise ConnectionRefusedError
        return await connect(url)

    monkeypatch.setattr(main, "get_settings", lambda: settings)
    monkeypatch.setattr(main, "RETRY_SECONDS", 0.02)
    monkeypatch.setattr(db, "connect", late)
    with TestClient(main.create_app()) as c:
        assert c.get("/papers").status_code == 503
        deadline = time.monotonic() + 5
        while c.get("/papers").status_code != 200:
            assert time.monotonic() < deadline
            time.sleep(0.02)


def test_terms_come_with_a_new_paper_and_can_be_found_again(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    pid = add(client)
    assert [t["term"] for t in client.get(f"/papers/{pid}/terms").json()["terms"]] == ["Sorting"]

    async def other(*_: Any) -> Glossary:
        return Glossary(terms=[Term(term="Memory", forms=["memory"], meaning="Space.")])

    monkeypatch.setattr(papers_library, "extract_terms", other)
    assert client.post(f"/papers/{pid}/terms").json()["terms"][0]["term"] == "Memory"
    assert client.get(f"/papers/{pid}/terms").json()["terms"][0]["term"] == "Memory"


def test_the_paper_own_terms_come_first_and_the_model_adds_the_rest(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    own = Glossary(terms=[Term(term="Memory", forms=["memory"], meaning="Space.")], model="rules")
    monkeypatch.setattr(papers_library, "rule_terms", lambda _: own)
    pid = add(client, build=False)
    assert client.get(f"/papers/{pid}/terms").json() == own.model_dump(mode="json")

    assert client.post(f"/papers/{pid}/extract").status_code == 200
    finish(client, pid)
    glossary = client.get(f"/papers/{pid}/terms").json()
    assert [t["term"] for t in glossary["terms"]] == ["Memory", "Sorting"]
    assert glossary["model"] == "rules + fake"


def test_a_failed_terms_pass_does_not_fail_the_paper(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    async def fail(*_: Any) -> Any:
        raise LLMError("no")

    monkeypatch.setattr(papers_library, "extract_terms", fail)
    pid = add(client)
    assert client.get(f"/papers/{pid}/terms").json() is None
    assert client.post(f"/papers/{pid}/terms").status_code == 502


def test_terms_need_a_parsed_paper(client: TestClient, stuck: str) -> None:
    assert client.post(f"/papers/{stuck}/terms").status_code == 409


def test_papers_queued_behind_two_being_read_say_they_wait(client: TestClient, stuck: str) -> None:
    second = upload(client, PDF + b"\n%second").json()["paper"]["id"]
    third = upload(client, PDF + b"\n%third").json()["paper"]["id"]
    deadline = time.monotonic() + 5
    while _message(client, third) != WAITING_TO_READ:
        assert time.monotonic() < deadline
        time.sleep(0.05)
    for reading in (stuck, second):
        assert _message(client, reading) != WAITING_TO_READ


def _message(client: TestClient, paper_id: str) -> str | None:
    message: str | None = (client.get(f"/papers/{paper_id}").json()["progress"] or {}).get("message")
    return message


def test_papers_waiting_to_be_read_do_not_hold_their_pdfs(
    client: TestClient, stuck: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    size = 4_000_000

    async def big(arxiv_id: str) -> bytes:
        return PDF + arxiv_id.encode() * (size // len(arxiv_id))

    monkeypatch.setattr(papers_library, "fetch_pdf", big)
    tracemalloc.start()
    try:
        urls = [f"2001.{i:05}" for i in range(1, 9)]
        added = [client.post("/papers/arxiv", json={"url": u}).json()["paper"]["id"] for u in urls]
        deadline = time.monotonic() + 10
        while sum(_message(client, pid) == WAITING_TO_READ for pid in added) < 7:
            assert time.monotonic() < deadline
            time.sleep(0.05)
        assert tracemalloc.get_traced_memory()[0] < 3 * size
    finally:
        tracemalloc.stop()


def test_a_paper_without_text_does_not_keep_the_others_from_being_embedded(
    client: TestClient, settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    older = add(client, build=False)
    scan = small_doc().model_copy(update={"sentences": []})
    monkeypatch.setattr(papers_library, "parse_pdf", lambda *_: asyncio.sleep(0, scan))
    finish(client, upload(client, make_pdf([""])).json()["paper"]["id"])

    vectors = {"embed": lambda texts: [[1.0, 0.0] for _ in texts]}
    monkeypatch.setattr(papers_library, "ModelSelector", lambda: FakeSelector(vectors))
    with TestClient(main.create_app()):
        deadline = time.monotonic() + 5
        while not (settings.data_dir / "embeddings" / f"{older}.npz").exists():
            assert time.monotonic() < deadline
            time.sleep(0.05)

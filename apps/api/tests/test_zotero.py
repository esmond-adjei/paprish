from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from paprish_api.config import Settings
from paprish_api.testing import finish
from paprish_api.zotero import importer
from paprish_pipeline.parse.pdf import page_frames
from paprish_pipeline.sources import zotero_web
from paprish_pipeline.sources.zotero import ZoteroAnnotation
from paprish_pipeline.testing import make_pdf, make_zotero, zotero_org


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
    monkeypatch.setattr(importer, "get_settings", lambda: settings.model_copy(update={"zotero_dir": folder}))
    status_now = client.get("/zotero").json()
    assert (status_now["found"], status_now["with_pdf"], status_now["without_pdf"]) == (True, 2, 1)
    reading = next(c["key"] for c in status_now["collections"] if c["name"] == "Reading")

    result = client.post("/zotero/import", json={"collections": [reading]}).json()
    assert result == {"added": 1, "skipped": 0, "without_pdf": 1, "annotations": 1, "failed": []}
    paper = next(p for p in client.get("/papers").json() if p["source"] == "zotero")
    assert (paper["title"], paper["tags"], paper["collections"], paper["kind"]) == (
        "From Zotero",
        ["compilers"],
        ["Reading"],
        "journal-article",
    )
    done = finish(client, paper["id"])
    assert (done["status"], done["graph_version"]) == ("ready", None)

    (note,) = client.get(f"/papers/{paper['id']}/annotations").json()
    assert (note["color"], note["comment"], note["quote"]) == ("green", "key line", "Zotero paper.")
    box = note["bboxes"][0]
    assert (box["page"], box["x0"], box["y0"], box["y1"]) == (1, 72, 792 - 712, 792 - 700)

    again = client.post("/zotero/import", json={}).json()
    assert (again["added"], again["skipped"]) == (1, 1)
    assert client.get("/zotero").json()["imported"] == 2


def test_a_highlight_lands_on_its_words_when_the_page_is_cropped() -> None:
    highlight = ZoteroAnnotation("highlight", 0, [(122, 760, 250, 772)], "Words", "", "#ffd400")
    placed = importer.to_annotation(highlight, page_frames(make_pdf(["Words"], box="/MediaBox [50 60 662 852]")))
    assert placed is not None
    assert [(b.x0, b.y0, b.x1, b.y1) for b in placed.bboxes] == [(72, 80, 200, 92)]


def test_zotero_missing_is_reported(
    client: TestClient, settings: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(importer, "get_settings", lambda: settings.model_copy(update={"zotero_dir": tmp_path / "none"}))
    assert client.get("/zotero").json()["found"] is False
    assert client.post("/zotero/import", json={}).status_code == 422


def test_the_zotero_folder_can_be_chosen_changed_and_reset(
    client: TestClient, settings: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(importer, "get_settings", lambda: settings.model_copy(update={"zotero_dir": tmp_path / "none"}))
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


def test_a_zotero_org_library_connects_by_key_and_imports(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    key = "k" * 24
    items = [
        {"key": "P1", "data": {"key": "P1", "itemType": "journalArticle", "title": "From the web", "collections": []}},
        {
            "key": "A1",
            "data": {
                "key": "A1",
                "itemType": "attachment",
                "parentItem": "P1",
                "contentType": "application/pdf",
                "linkMode": "imported_url",
            },
        },
        {"key": "P2", "data": {"key": "P2", "itemType": "book", "title": "No file", "collections": []}},
    ]
    transport, _ = zotero_org(key, items, [], {"A1": make_pdf(["A web paper."])})
    monkeypatch.setattr(zotero_web, "transport", transport)

    assert client.get("/zotero/web").json()["found"] is False
    assert client.post("/zotero/import", json={"source": "web"}).status_code == 409
    refused = client.put("/zotero/web", json={"key": "not-the-key"})
    assert refused.status_code == 422
    assert "doesn't know" in refused.json()["detail"]

    connected = client.put("/zotero/web", json={"key": key}).json()
    assert (connected["found"], connected["account"], connected["with_pdf"], connected["without_pdf"]) == (
        True,
        "grace",
        1,
        1,
    )
    assert key not in client.get("/zotero/web").text

    result = client.post("/zotero/import", json={"source": "web"}).json()
    assert (result["added"], result["without_pdf"], result["failed"]) == (1, 1, [])
    paper = next(p for p in client.get("/papers").json() if p["title"] == "From the web")
    assert paper["source"] == "zotero"
    assert client.get("/zotero/web").json()["imported"] == 1

    assert client.delete("/zotero/web").status_code == 204
    assert client.get("/zotero/web").json()["found"] is False

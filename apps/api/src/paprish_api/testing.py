"""Helpers for tests that drive the API through a TestClient."""

from typing import TYPE_CHECKING, Any

from paprish_pipeline.testing import make_pdf

if TYPE_CHECKING:
    from fastapi.testclient import TestClient

PDF = make_pdf(["Hello."])


def upload(client: TestClient, data: bytes = PDF) -> Any:
    return client.post("/papers", files={"file": ("my_paper.pdf", data, "application/pdf")})


def finish(client: TestClient, paper_id: str) -> Any:
    """Reading the event stream to its end waits for the job."""
    assert client.get(f"/papers/{paper_id}/events").status_code == 200
    return client.get(f"/papers/{paper_id}").json()


def add(client: TestClient, *, build: bool = True) -> str:
    paper_id: str = upload(client).json()["paper"]["id"]
    assert finish(client, paper_id)["status"] == "ready"
    if build:
        assert client.post(f"/papers/{paper_id}/extract").status_code == 200
        assert finish(client, paper_id)["graph_version"] == 1
    return paper_id

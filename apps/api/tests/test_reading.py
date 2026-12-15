from fastapi.testclient import TestClient

from paprish_api.testing import add, finish, upload
from paprish_pipeline.testing import make_pdf


def test_beats_add_up_by_page_and_day(client: TestClient) -> None:
    pid = add(client, build=False)
    url = f"/papers/{pid}/reading"
    assert client.get(url, params={"today": "2026-12-15"}).json() == {"today": 0, "pages": {}}
    for day, pages in (("2026-12-14", {"1": 60}), ("2026-12-15", {"1": 15, "2": 5}), ("2026-12-15", {"2": 10})):
        assert client.post(url, json={"day": day, "pages": pages}).status_code == 204
    assert client.get(url, params={"today": "2026-12-15"}).json() == {"today": 30, "pages": {"1": 75, "2": 15}}


def test_days_count_every_paper(client: TestClient) -> None:
    first = add(client, build=False)
    second = finish(client, upload(client, make_pdf(["Another paper."])).json()["paper"]["id"])["id"]
    for pid, day in ((first, "2026-12-01"), (first, "2026-12-15"), (second, "2026-12-15")):
        client.post(f"/papers/{pid}/reading", json={"day": day, "pages": {"1": 20}})
    days = client.get("/reading/days", params={"since": "2026-12-09"}).json()
    assert days == [{"day": "2026-12-15", "seconds": 40}]


def test_reading_goes_with_its_paper_and_refuses_nonsense(client: TestClient) -> None:
    pid = add(client, build=False)
    url = f"/papers/{pid}/reading"
    for pages in ({}, {"0": 5}, {"1": 0}, {"1": -5}, {"1": 90_000}):
        assert client.post(url, json={"day": "2026-12-15", "pages": pages}).status_code == 422
    client.post(url, json={"day": "2026-12-15", "pages": {"1": 20}})
    client.delete(f"/papers/{pid}")
    assert client.post(url, json={"day": "2026-12-15", "pages": {"1": 20}}).status_code == 404
    client.delete(f"/trash/{pid}")
    assert client.get("/reading/days", params={"since": "2026-12-01"}).json() == []

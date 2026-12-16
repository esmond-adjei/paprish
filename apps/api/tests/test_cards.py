from datetime import date, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient

from papergraph import Card, CardBody, CardEdit, CardMemory, CardPaper, Sureness
from paprish_api.cards.edit import edited
from paprish_api.cards.schedule import after, daily, in_order
from paprish_api.testing import add, finish, upload
from paprish_llm import LLMError
from paprish_pipeline.testing import make_pdf

DAY = date(2026, 12, 16)
WRITTEN = {
    "redacted": [{"sentence_id": "s0005", "hidden": "2.5 seconds"}],
    "traits": [{"sentence_id": "s0006", "text": "Needs twice the memory of its baseline"}],
    "challenges": [
        {"sentence_ids": ["s0006"], "challenge": "What is the cost?", "points": ["It needs twice the memory"]}
    ],
}


def card(cid: str, kind: Any = "term", paper: str = "a", memory: CardMemory | None = None) -> Card:
    return Card(
        id=cid, kind=kind, prompt="?", answer="!", paper=CardPaper(id=paper, title=paper), by="map", memory=memory
    )


def seen(box: int, due: date, sure: Sureness = "think", correct: bool = True) -> CardMemory:
    return CardMemory(box=box, due=due, last=DAY, sure=sure, correct=correct)


def answers(client: TestClient) -> dict[str, Any]:
    found: dict[str, Any] = client.app.state.library.selector.answers  # type: ignore[attr-defined]
    return found


def written(client: TestClient) -> tuple[str, dict[str, Any]]:
    pid = add(client)
    answers(client)["CardsOut"] = WRITTEN
    deck = client.post(f"/papers/{pid}/cards/write", params={"today": str(DAY)})
    assert deck.status_code == 200
    return pid, deck.json()


@pytest.mark.parametrize(
    ("box", "sure", "correct", "now", "wait"),
    [
        (None, "guess", True, 1, 1),
        (None, "think", True, 1, 1),
        (None, "certain", True, 2, 3),
        (3, "guess", True, 3, 7),
        (3, "certain", True, 5, 60),
        (5, "certain", True, 5, 60),
        (4, "think", False, 0, 0),
    ],
)
def test_sureness_sets_how_far_a_card_climbs(box: int | None, sure: Any, correct: bool, now: int, wait: int) -> None:
    assert after(box, sure, correct, DAY) == (now, DAY + timedelta(days=wait))


def test_confident_mistakes_come_first_then_weak_then_new_ones_of_each_kind() -> None:
    later = DAY + timedelta(days=3)
    cards = [
        card("new1"),
        card("new2"),
        card("link", "link"),
        card("later", memory=seen(2, later)),
        card("known", memory=seen(2, DAY)),
        card("missed", memory=seen(0, DAY, "guess", correct=False)),
        card("stung", memory=seen(0, DAY, "certain", correct=False)),
    ]
    assert [c.id for c in in_order(cards, DAY)] == ["stung", "missed", "known", "new1", "link", "new2", "later"]


def test_the_daily_cards_mix_papers() -> None:
    cards = [card(f"a{i}") for i in range(6)] + [card("b1", paper="b")]
    assert [c.id for c in daily(cards, DAY, 3)] == ["a0", "a1", "b1"]
    # One paper alone still fills the day.
    assert len(daily(cards[:6], DAY, 5)) == 5


def test_a_deck_is_written_answered_and_remembered(client: TestClient) -> None:
    pid, deck = written(client)
    assert deck["written"] is True
    kinds = [c["kind"] for c in deck["cards"]]
    assert "redacted" in kinds
    assert "defend" in kinds
    # Traits wait for another paper to be told apart from.
    assert "versus" not in kinds

    ink = next(c for c in deck["cards"] if c["kind"] == "redacted")
    assert (ink["answer"], ink["memory"]) == ("2.5 seconds", None)
    body = {"day": str(DAY), "sure": "certain", "correct": False}
    done = client.post(f"/cards/{ink['id']}/answers", json=body).json()
    assert done["memory"] == {"box": 0, "due": str(DAY), "last": str(DAY), "sure": "certain", "correct": False}
    again = client.get(f"/papers/{pid}/cards", params={"today": str(DAY)}).json()
    assert again["cards"][0]["id"] == ink["id"]
    sure = {j["sure"]: (j["asked"], j["right"]) for j in client.get("/cards/judgement").json()}
    assert sure == {"guess": (0, 0), "think": (0, 0), "certain": (1, 0)}


def test_removed_cards_stay_away_when_the_deck_is_made_again(client: TestClient) -> None:
    pid, _ = written(client)
    url = f"/papers/{pid}/cards"
    glossary = {
        "terms": [{"term": "Sorting", "forms": ["sorting"], "meaning": "Putting many things into their right order."}]
    }
    answers(client)["TermsOut"] = glossary
    assert client.post(f"/papers/{pid}/terms").status_code == 200
    [term] = [c for c in client.get(url, params={"today": str(DAY)}).json()["cards"] if c["kind"] == "term"]
    assert client.delete(f"/cards/{term['id']}").status_code == 204
    assert client.delete(f"/cards/{term['id']}").status_code == 404
    answers(client)["TermsOut"] = {"terms": [*glossary["terms"], {"term": "Memory", "forms": [], "meaning": "x"}]}
    client.post(f"/papers/{pid}/terms")
    assert "term" not in [c["kind"] for c in client.get(url, params={"today": str(DAY)}).json()["cards"]]


def test_a_reader_makes_a_card(client: TestClient) -> None:
    pid = add(client, build=False)
    url = f"/papers/{pid}/cards"
    made = client.post(url, json={"prompt": "Why?", "answer": "Because."})
    assert made.status_code == 201
    assert (made.json()["kind"], made.json()["by"]) == ("own", "reader")
    assert client.post(url, json={"prompt": "Why?"}).status_code == 422
    assert client.post(url, json={"prompt": "Why?", "picture": "/papers/x/notebook/pictures/a.png"}).status_code == 422


def test_the_reviewer_judges_a_defence(client: TestClient) -> None:
    _, deck = written(client)
    ask = next(c for c in deck["cards"] if c["kind"] == "defend")
    other = next(c for c in deck["cards"] if c["kind"] != "defend")
    answers(client)["DefenceOut"] = {"points_made": [1], "wrong": False, "reply": "Good."}
    url = f"/cards/{ask['id']}/defence"
    assert client.post(url, json={"text": "Memory."}).json() == {
        "verdict": "strong",
        "reply": "Good.",
        "covered": [True],
    }
    assert client.post(f"/cards/{other['id']}/defence", json={"text": "Memory."}).status_code == 409
    answers(client)["DefenceOut"] = LLMError("asleep")
    assert client.post(url, json={"text": "Memory."}).status_code == 502


def test_failed_writing_says_why_and_can_be_tried_again(client: TestClient) -> None:
    pid = add(client)
    url = f"/papers/{pid}/cards/write"
    answers(client)["CardsOut"] = LLMError("asleep")
    assert "asleep" in client.post(url, params={"today": str(DAY)}).json()["detail"]
    answers(client)["CardsOut"] = {"redacted": [{"sentence_id": "s0005", "hidden": "not there"}]}
    assert client.post(url, params={"today": str(DAY)}).status_code == 502
    assert client.get(f"/papers/{pid}/cards", params={"today": str(DAY)}).json()["written"] is False
    answers(client)["CardsOut"] = WRITTEN
    assert client.post(url, params={"today": str(DAY)}).json()["written"] is True


def test_the_daily_cards_count_down_and_leave_out_unread_papers(client: TestClient) -> None:
    today = {"today": str(DAY)}
    assert client.get("/cards/daily", params=today).json() == {"done": 0, "cards": []}
    written(client)
    first = client.get("/cards/daily", params=today).json()
    assert [c["kind"] for c in first["cards"]].count("versus") == 0
    asked = first["cards"][0]
    body = {"day": str(DAY), "sure": "think", "correct": False, "daily": True}
    client.post(f"/cards/{asked['id']}/answers", json=body)
    then = client.get("/cards/daily", params=today).json()
    assert then["done"] == 1
    assert asked["id"] not in [c["id"] for c in then["cards"]]


def test_the_readers_own_cards_follow_a_merge_and_come_back(client: TestClient) -> None:
    keep = add(client, build=False)
    other = finish(client, upload(client, make_pdf(["Another copy."])).json()["paper"]["id"])["id"]
    client.post(f"/papers/{other}/cards", json={"prompt": "Why?", "answer": "Because."})

    def prompts(pid: str) -> list[str]:
        cards = client.get(f"/papers/{pid}/cards", params={"today": str(DAY)}).json()["cards"]
        return [c["prompt"] for c in cards if c["by"] == "reader"]

    assert client.post("/duplicates/merge", json={"keep": keep, "others": [other]}).status_code == 200
    assert prompts(keep) == ["Why?"]
    client.post(f"/trash/{other}/restore")
    assert (prompts(keep), prompts(other)) == ([], ["Why?"])


def test_figures_are_drawn_without_their_page(client: TestClient) -> None:
    pid = add(client, build=False)
    found = client.get(f"/papers/{pid}/figures/nope")
    assert found.status_code == 404


def deck_of(client: TestClient, pid: str) -> dict[str, Any]:
    found: dict[str, Any] = client.get(f"/papers/{pid}/cards", params={"today": str(DAY)}).json()
    return found


def test_an_archived_card_is_listed_but_not_asked(client: TestClient) -> None:
    pid, deck = written(client)
    assert [c["kind"] for c in deck["daily"]] == ["versus"]
    cid = deck["cards"][0]["id"]
    body = {"day": str(DAY), "sure": "think", "correct": True}
    client.post(f"/cards/{cid}/answers", json=body)
    assert client.patch(f"/cards/{cid}", json={"archived": True}).json()["archived"] is True
    now = deck_of(client, pid)
    assert cid not in [c["id"] for c in now["cards"]]
    assert [c["id"] for c in now["archived"]] == [cid]
    later = client.get("/cards/daily", params={"today": str(DAY + timedelta(days=9))}).json()
    assert later["cards"]
    assert cid not in [c["id"] for c in later["cards"]]
    back = client.patch(f"/cards/{cid}", json={"archived": False}).json()
    assert back["memory"]["box"] == 1
    assert deck_of(client, pid)["archived"] == []


def test_a_deleted_card_can_be_brought_back_and_is_not_written_again(client: TestClient) -> None:
    pid, deck = written(client)
    cid = next(c["id"] for c in deck["cards"] if c["kind"] == "redacted")
    client.delete(f"/cards/{cid}")
    assert client.patch(f"/cards/{cid}", json={"archived": True}).status_code == 404
    again = client.post(f"/papers/{pid}/cards/write", params={"today": str(DAY)}).json()
    assert "redacted" not in [c["kind"] for c in again["cards"]]
    assert client.post(f"/cards/{cid}/restore").json()["id"] == cid
    assert cid in [c["id"] for c in deck_of(client, pid)["cards"]]


def test_the_readers_wording_outlives_a_new_map(client: TestClient) -> None:
    pid = add(client)
    terms = [{"term": "Sorting", "forms": ["sorting"], "meaning": "Putting many things into their right order."}]
    answers(client)["TermsOut"] = {"terms": terms}
    client.post(f"/papers/{pid}/terms")
    [term] = [c for c in deck_of(client, pid)["cards"] if c["kind"] == "term"]
    new = client.patch(f"/cards/{term['id']}", json={"prompt": " Ordering things. ", "accept": ["ordering", ""]}).json()
    assert (new["prompt"], new["accept"]) == ("Ordering things.", ["Sorting", "ordering"])
    answers(client)["TermsOut"] = {"terms": [{"term": "Memory", "forms": [], "meaning": "Where values are kept."}]}
    client.post(f"/papers/{pid}/terms")
    assert "Ordering things." in [c["prompt"] for c in deck_of(client, pid)["cards"]]


def body_of(kind: Any, **over: Any) -> CardBody:
    return CardBody(**{"kind": kind, "prompt": "?", "answer": "a", **over})


@pytest.mark.parametrize(
    ("body", "edit"),
    [
        (body_of("own"), {"answer": " "}),
        (body_of("own"), {"prompt": " "}),
        (body_of("redacted", passage="a b b"), {"answer": "b"}),
        (body_of("redacted", passage="a bc"), {"answer": "b"}),
        (body_of("result", choices=["a", "b"]), {"answer": "c"}),
        (body_of("result", choices=["a", "b"]), {"choices": ["a", "a"]}),
        (body_of("result", choices=["a", "b"]), {"choices": ["a"]}),
        (body_of("defend", points=["a"]), {"points": [" "]}),
        (body_of("forgery", choices=["a", "b"]), {"answer": "b"}),
        (body_of("link", choices=["a", "b"]), {"choices": ["a", "c"]}),
    ],
)
def test_an_edit_that_leaves_no_answer_is_refused(body: CardBody, edit: dict[str, Any]) -> None:
    with pytest.raises(ValueError, match=r"^[A-Z]"):
        edited(body, CardEdit(**edit))


def test_an_edit_changes_the_answer_wherever_it_is_kept() -> None:
    ink = edited(body_of("redacted", passage="a b", accept=["a", "A."]), CardEdit(answer="b"))
    assert (ink.answer, ink.accept) == ("b", ["b", "A."])
    ask = edited(body_of("defend", points=["a"]), CardEdit(points=["b", "c"]))
    assert ask.answer == "b c"
    result = edited(body_of("result", choices=["a", "b"], why="x"), CardEdit(answer="c", choices=["c", "b"], why=""))
    assert (result.answer, result.why) == ("c", None)

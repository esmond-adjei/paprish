import json
from typing import Any

from fastapi.testclient import TestClient

from paprish_api.testing import add
from paprish_llm import LLMError


def _events(text: str) -> list[dict[str, Any]]:
    return [json.loads(line[5:]) for line in text.splitlines() if line.startswith("data:")]


def test_chat_streams_an_answer_with_checked_citations_and_keeps_the_conversation(client: TestClient) -> None:
    pid = add(client, build=False)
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
    pid = add(client, build=False)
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
    pid = add(client, build=False)
    client.app.state.library.selector.answers["chat"] = LLMError("offline")  # type: ignore[attr-defined]
    sent = _events(client.post(f"/papers/{pid}/chat", json={"question": "Hello?"}).text)
    assert [e["kind"] for e in sent] == ["question", "error"]
    assert "offline" in sent[-1]["text"]
    assert client.get(f"/papers/{pid}/chat").json() == []


def test_chat_needs_a_parsed_paper(client: TestClient, stuck: str) -> None:
    assert client.post(f"/papers/{stuck}/chat", json={"question": "Hello?"}).status_code == 409

import asyncio
import json
import re
import time
from typing import Any

import pytest
from fastapi.testclient import TestClient

from papergraph import ChatAsk
from paprish_api.chat.turns import StillAnsweringError
from paprish_api.testing import add
from paprish_llm import LLMError, Stage
from paprish_pipeline.testing import small_doc


def _events(text: str) -> list[dict[str, Any]]:
    return [json.loads(line[5:]) for line in text.splitlines() if line.startswith("data:")]


def _answers(client: TestClient) -> dict[str, Any]:
    return client.app.state.library.selector.answers  # type: ignore[attr-defined,no-any-return]


def _ask_and_leave(client: TestClient, pid: str, question: str, chat_id: str | None = None) -> str:
    """Asks, reads only the saved question, and hangs up, as a reader who reloads does."""
    body: dict[str, Any] = {"question": question} | ({"chat_id": chat_id} if chat_id else {})
    with client.stream("POST", f"/papers/{pid}/chat", json=body) as response:
        for line in response.iter_lines():
            if line.startswith("data:"):
                return str(json.loads(line[5:])["message"]["chat_id"])
    raise AssertionError("no question came back")


def _wait_until_answered(client: TestClient, pid: str, cid: str) -> list[dict[str, Any]]:
    for _ in range(100):
        saved: list[dict[str, Any]] = client.get(f"/papers/{pid}/chats/{cid}").json()
        if saved and all(m["status"] == "done" for m in saved):
            return saved
        time.sleep(0.05)
    raise AssertionError("the answer never finished")


def test_chat_streams_an_answer_with_checked_citations_and_keeps_the_conversation(client: TestClient) -> None:
    pid = add(client, build=False)
    answers = _answers(client)
    answers["chat"] = "It sorts quickly [s0005], but not [s9999].\n\nBeyond the paper: heaps are old [s0006]."

    sent = _events(client.post(f"/papers/{pid}/chat", json={"question": "How fast does it sort?"}).text)
    assert sent[0]["kind"] == "question"
    assert sent[0]["message"]["content"] == "How fast does it sort?"
    cid = sent[0]["message"]["chat_id"]
    assert "".join(e["text"] for e in sent if e["kind"] == "text") == answers["chat"]
    answer = sent[-1]["message"]
    assert sent[-1]["kind"] == "answer"
    assert answer["content"] == "It sorts quickly [s0005], but not.\n\nBeyond the paper: heaps are old."
    assert [c["sentence_id"] for c in answer["citations"]] == ["s0005"]
    assert answer["citations"][0]["quote"]
    assert answer["model"]

    answers["chat"] = "Twice the memory [s0006]."
    body = {"question": "Any cost?", "chat_id": cid, "context_kind": "selection", "context": "Uses twice the memory."}
    assert _events(client.post(f"/papers/{pid}/chat", json=body).text)[-1]["kind"] == "answer"
    asked = answers["chat_requests"][-1]
    assert [t.role for t in asked.turns] == ["user", "assistant", "user"]
    assert "Uses twice the memory." in asked.turns[-1].content
    assert asked.document.startswith("TITLE:")

    threads = client.get(f"/papers/{pid}/chats").json()
    assert [(t["id"], t["title"], t["writing"]) for t in threads] == [(cid, "How fast does it sort?", False)]
    saved = client.get(f"/papers/{pid}/chats/{cid}").json()
    assert [m["role"] for m in saved] == ["user", "assistant", "user", "assistant"]
    assert saved[2]["context"] == "Uses twice the memory."
    assert client.delete(f"/papers/{pid}/chats/{cid}").status_code == 204
    assert client.get(f"/papers/{pid}/chats").json() == []


def test_chat_shows_the_figures_an_answer_points_to_and_saves_them(client: TestClient) -> None:
    pid = add(client, build=False)
    answers = _answers(client)
    answers["chat"] = "The curve rises [fig_0] and falls [fig9].\n\nBeyond the paper: old [fig_0]."

    sent = _events(client.post(f"/papers/{pid}/chat", json={"question": "What does Figure 1 show?"}).text)
    answer = sent[-1]["message"]
    assert answer["content"] == "The curve rises [fig_0] and falls.\n\nBeyond the paper: old."
    assert [(f["id"], f["label"], f["caption"], f["page"]) for f in answer["figures"]] == [
        ("fig_0", "Figure 1", "Time against input size.", 2)
    ]
    assert answer["figures"][0]["bboxes"]
    asked = answers["chat_requests"][-1]
    assert "[fig_0] Figure 1, page 2: Time against input size." in asked.document

    cid = sent[0]["message"]["chat_id"]
    saved = client.get(f"/papers/{pid}/chats/{cid}").json()
    assert saved[-1]["figures"][0]["id"] == "fig_0"


def test_a_number_the_map_holds_is_answered_without_a_model(client: TestClient) -> None:
    pid = add(client)
    answers = _answers(client)
    asked = len(answers.get("chat_requests", []))
    sent = _events(client.post(f"/papers/{pid}/chat", json={"question": "How many items?"}).text)
    answer = sent[-1]["message"]
    assert answer["model"] == "paprish:map"
    assert answer["content"].startswith("items: 40000")
    assert len(answers.get("chat_requests", [])) == asked

    answers["chat"] = "To fill the heap [s0005]."
    sent = _events(client.post(f"/papers/{pid}/chat", json={"question": "Why so many items?"}).text)
    assert sent[-1]["message"]["model"] != "paprish:map"


def test_each_conversation_keeps_its_own_history_and_can_be_renamed(client: TestClient) -> None:
    pid = add(client, build=False)
    answers = _answers(client)
    answers["chat"] = "Fast [s0005]."
    first = _events(client.post(f"/papers/{pid}/chat", json={"question": "How fast?"}).text)[0]
    second = _events(client.post(f"/papers/{pid}/chat", json={"question": "What does it cost?"}).text)[0]
    assert first["message"]["chat_id"] != second["message"]["chat_id"]
    assert [t.role for t in answers["chat_requests"][-1].turns] == ["user"]

    threads = client.get(f"/papers/{pid}/chats").json()
    assert [t["title"] for t in threads] == ["What does it cost?", "How fast?"]
    renamed = client.patch(f"/papers/{pid}/chats/{threads[1]['id']}", json={"title": "Speed"}).json()
    assert renamed["title"] == "Speed"
    assert client.get(f"/papers/{pid}/chats/nope").status_code == 404
    unknown = client.post(f"/papers/{pid}/chat", json={"question": "Hi", "chat_id": "nope"})
    assert unknown.status_code == 404


def test_chat_streams_the_models_reasoning_first_and_saves_it_with_the_answer(client: TestClient) -> None:
    pid = add(client, build=False)
    answers = _answers(client)
    answers["chat"] = "It sorts quickly [s0005]."
    answers["chat_thinking"] = "They ask about speed; s0005 covers it."

    sent = _events(client.post(f"/papers/{pid}/chat", json={"question": "How fast?"}).text)
    kinds = [e["kind"] for e in sent]
    assert kinds.index("thinking") < kinds.index("text")
    assert "".join(e["text"] for e in sent if e["kind"] == "thinking") == answers["chat_thinking"]
    assert sent[-1]["message"]["thinking"] == answers["chat_thinking"]
    assert sent[-1]["message"]["content"] == "It sorts quickly [s0005]."
    cid = sent[0]["message"]["chat_id"]
    assert client.get(f"/papers/{pid}/chats/{cid}").json()[-1]["thinking"] == answers["chat_thinking"]


def test_an_answer_goes_on_when_the_reader_leaves_and_can_be_joined_again(client: TestClient) -> None:
    pid = add(client, build=False)
    answers = _answers(client)
    answers["chat"] = "It sorts quickly, in a fraction of the usual time [s0005]."
    answers["chat_delay"] = 0.05

    cid = _ask_and_leave(client, pid, "How fast?")
    assert client.get(f"/papers/{pid}/chats").json()[0]["writing"] is True
    assert client.post(f"/papers/{pid}/chat", json={"question": "Again?", "chat_id": cid}).status_code == 409
    joined = _events(client.get(f"/papers/{pid}/chats/{cid}/answer").text)
    assert joined[0]["kind"] == "writing"
    assert joined[0]["message"]["status"] == "writing"
    written = joined[0]["message"]["content"] + "".join(e["text"] for e in joined if e["kind"] == "text")
    assert written == answers["chat"]
    assert joined[-1]["kind"] == "answer"

    saved = _wait_until_answered(client, pid, cid)
    assert saved[-1]["content"] == "It sorts quickly, in a fraction of the usual time [s0005]."
    assert client.get(f"/papers/{pid}/chats/{cid}/answer").text.strip() == ""


def test_stopping_before_any_text_takes_the_question_away(client: TestClient) -> None:
    pid = add(client, build=False)
    answers = _answers(client)
    answers["chat"] = "Too slow to begin."
    answers["chat_delay"] = 0.5

    cid = _ask_and_leave(client, pid, "Hello?")
    assert client.post(f"/papers/{pid}/chats/{cid}/stop").status_code == 204
    assert client.get(f"/papers/{pid}/chats").json() == []


def test_a_chat_takes_one_question_at_a_time_even_from_two_windows(client: TestClient) -> None:
    pid = add(client, build=False)
    _answers(client)["chat"] = "It sorts quickly [s0005]."
    cid = _events(client.post(f"/papers/{pid}/chat", json={"question": "How fast?"}).text)[0]["message"]["chat_id"]
    turns = client.app.state.turns  # type: ignore[attr-defined]

    async def both() -> list[Any]:
        asks = [turns.ask(pid, small_doc(), ChatAsk(question=q, chat_id=cid)) for q in ("One?", "Two?")]
        return await asyncio.gather(*asks, return_exceptions=True)

    assert client.portal is not None
    first, second = client.portal.call(both)
    assert isinstance(second, StillAnsweringError)
    assert first.question.content == "One?"
    assert [m["content"] for m in _wait_until_answered(client, pid, cid) if m["role"] == "user"] == [
        "How fast?",
        "One?",
    ]


@pytest.mark.parametrize("already_saving", [False, True])
def test_stopping_twice_or_while_the_answer_is_saved_keeps_it(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, already_saving: bool
) -> None:
    pid = add(client, build=False)
    turns = client.app.state.turns  # type: ignore[attr-defined]
    finish, saving = turns.stores.chat.finish, asyncio.Event()

    async def slow(*args: Any, **kwargs: Any) -> Any:
        saving.set()
        await asyncio.sleep(0.05)
        return await finish(*args, **kwargs)

    monkeypatch.setattr(turns.stores.chat, "finish", slow)
    _answers(client).update(chat="It sorts quickly, in a fraction of the usual time.", chat_delay=0.02)

    async def stop_twice() -> list[str]:
        turn = await turns.ask(pid, small_doc(), ChatAsk(question="How fast?"))
        if already_saving:
            await saving.wait()
        else:
            async for event in turns.follow(turn, from_start=True):
                if event.kind == "text":
                    break
        first = asyncio.create_task(turns.stop(turn.answer.chat_id))
        await saving.wait()
        await turns.stop(turn.answer.chat_id)
        await first
        return [m.status for m in await turns.stores.chat.messages(turn.answer.chat_id)]

    assert client.portal is not None
    assert client.portal.call(stop_twice) == ["done", "done"]


def test_an_answer_cut_off_by_a_restart_keeps_what_was_written(client: TestClient) -> None:
    pid = add(client, build=False)
    turns = client.app.state.turns  # type: ignore[attr-defined]
    store = turns.stores.chat
    portal = client.portal
    assert portal is not None
    thread = portal.call(store.start, pid, "Half done?")
    portal.call(store.add, pid, thread.id, "user", "Half done?")
    answer = portal.call(lambda: store.add(pid, thread.id, "assistant", "", status="writing", model="m"))
    portal.call(store.write, answer.id, "It sorts [s0005] and", None)
    other = portal.call(store.start, pid, "Not begun?")
    portal.call(store.add, pid, other.id, "user", "Not begun?")
    portal.call(lambda: store.add(pid, other.id, "assistant", "", status="writing"))

    portal.call(turns.recover)
    saved = client.get(f"/papers/{pid}/chats/{thread.id}").json()
    assert [(m["status"], m["content"]) for m in saved][-1] == ("done", "It sorts [s0005] and")
    assert [c["sentence_id"] for c in saved[-1]["citations"]] == ["s0005"]
    assert [t["id"] for t in client.get(f"/papers/{pid}/chats").json()] == [thread.id]


def test_a_failed_answer_leaves_no_question_behind(client: TestClient) -> None:
    pid = add(client, build=False)
    _answers(client)["chat"] = LLMError("offline")
    sent = _events(client.post(f"/papers/{pid}/chat", json={"question": "Hello?"}).text)
    assert [e["kind"] for e in sent] == ["question", "error"]
    assert "offline" in sent[-1]["text"]
    assert client.get(f"/papers/{pid}/chats").json() == []


def test_chat_needs_a_parsed_paper(client: TestClient, stuck: str) -> None:
    assert client.post(f"/papers/{stuck}/chat", json={"question": "Hello?"}).status_code == 409


def test_a_question_across_the_library_answers_from_matching_passages(client: TestClient) -> None:
    pid = add(client, build=False)
    answers = _answers(client)
    answers["chat"] = "One paper sorts 40K items in 2.5 s [1:s0005], another [7:s0001]."
    sent = _events(client.post("/library/ask", json={"question": "How many items get sorted?"}).text)
    assert "".join(e["text"] for e in sent if e["kind"] == "text") == answers["chat"]
    final = sent[-1]
    assert final["kind"] == "answer"
    assert final["answer"]["content"] == f"One paper sorts 40K items in 2.5 s [{pid}:s0005], another."
    assert [(c["paper_id"], c["sentence_id"]) for c in final["answer"]["citations"]] == [(pid, "s0005")]
    assert final["answer"]["papers"] == 1
    assert "PAPER 1:" in answers["chat_requests"][-1].document
    thread = final["answer"]["thread_id"]
    saved = client.get(f"/library/threads/{thread}").json()
    assert [(a["id"], a["question"], a["content"]) for a in saved] == [
        (final["answer"]["id"], "How many items get sorted?", final["answer"]["content"])
    ]
    assert saved[0]["citations"][0]["sentence_id"] == "s0005"

    sent = _events(client.post("/library/ask", json={"question": "zebra giraffe"}).text)
    assert [e["kind"] for e in sent] == ["error"]
    assert "No paper in the library" in sent[0]["text"]

    answers["chat"] = LLMError("offline")
    sent = _events(client.post("/library/ask", json={"question": "items sorted"}).text)
    assert sent[-1]["kind"] == "error"
    assert "offline" in sent[-1]["text"]


def test_a_png_or_jpeg_picture_is_shown_to_the_model_but_never_saved(client: TestClient) -> None:
    pid = add(client, build=False)
    answers = _answers(client)
    answers["chat"] = "It plots speed [s0005]."
    picture = "data:image/png;base64,iVBORw0KGgo="
    body = {"question": "What does it show?", "context_kind": "picture", "context": "page 2", "image": picture}
    sent = _events(client.post(f"/papers/{pid}/chat", json=body).text)
    assert sent[-1]["kind"] == "answer"
    asked = answers["chat_requests"][-1].turns[-1]
    assert asked.images == (picture,)
    assert "attached picture, cut from the paper (page 2)" in asked.content
    assert "each symbol" in asked.content
    saved = client.get(f"/papers/{pid}/chats/{sent[0]['message']['chat_id']}").json()
    assert saved[0]["context"] == "page 2"
    assert "base64" not in str(saved)

    svg = body | {"image": "data:image/svg+xml;base64,PHN2Zz4="}
    assert client.post(f"/papers/{pid}/chat", json=svg).status_code == 422


def test_suggested_questions_suit_any_paper_and_need_no_model(client: TestClient) -> None:
    pid = add(client)
    answers = _answers(client)
    answers["chat"] = LLMError("down")
    questions = client.get(f"/papers/{pid}/chat/suggestions").json()["questions"]
    assert len(questions) == 3
    assert all(q.endswith("?") for q in questions)


def test_a_question_can_be_taken_back_with_all_that_followed(client: TestClient) -> None:
    pid = add(client, build=False)
    _answers(client)["chat"] = "It sorts quickly [s0005]."
    first = _events(client.post(f"/papers/{pid}/chat", json={"question": "How fast is it?"}).text)
    cid = first[0]["message"]["chat_id"]
    second = _events(client.post(f"/papers/{pid}/chat", json={"question": "Any cost?", "chat_id": cid}).text)
    asked = second[0]["message"]["id"]

    assert client.delete(f"/papers/{pid}/chats/{cid}/messages/nope").status_code == 404
    assert client.delete(f"/papers/{pid}/chats/{cid}/messages/{asked}").status_code == 204
    saved = client.get(f"/papers/{pid}/chats/{cid}").json()
    assert [m["content"] for m in saved if m["role"] == "user"] == ["How fast is it?"]
    assert len(saved) == 2

    again = _events(client.post(f"/papers/{pid}/chat", json={"question": "What does it cost?", "chat_id": cid}).text)
    assert again[-1]["kind"] == "answer"


def test_a_library_question_finds_a_passage_by_meaning_when_no_word_matches(client: TestClient) -> None:
    answers = _answers(client)

    def embed(texts: list[str]) -> list[list[float]]:
        # Memory, the other sentences, and an unrelated question each point their own way.
        return [
            [1.0, 0.0, 0.0]
            if re.search(r"memory|\bram\b", t, re.I)
            else [0.0, 0.0, 1.0]
            if "zebra" in t
            else [0.0, 1.0, 0.0]
            for t in texts
        ]

    answers["embed"] = embed
    pid = add(client, build=False)
    vectors = client.app.state.library.models_dir.parent / "embeddings" / f"{pid}.npz"  # type: ignore[attr-defined]
    for _ in range(50):
        if vectors.exists():
            break
        time.sleep(0.1)
    assert vectors.exists()
    answers["chat"] = "It takes twice the baseline's [1:s0006]."
    sent = _events(client.post("/library/ask", json={"question": "How much RAM?"}).text)
    assert sent[-1]["kind"] == "answer"
    assert "twice the memory" in answers["chat_requests"][-1].document

    sent = _events(client.post("/library/ask", json={"question": "zebra giraffe"}).text)
    assert [e["kind"] for e in sent] == ["error"]


def test_library_conversations_are_kept_renamed_and_deleted(client: TestClient) -> None:
    add(client, build=False)
    _answers(client)["chat"] = "Items get sorted [1:s0005]."
    first = _events(client.post("/library/ask", json={"question": "How   many items?"}).text)[-1]["answer"]
    thread = first["thread_id"]
    follow = {"question": "What items are sorted?", "thread_id": thread}
    second = _events(client.post("/library/ask", json=follow).text)[-1]["answer"]
    assert second["thread_id"] == thread
    other = _events(client.post("/library/ask", json={"question": "Sorted items again?"}).text)[-1]["answer"]
    assert other["thread_id"] != thread

    listed = client.get("/library/threads").json()
    assert [(t["id"], t["title"]) for t in listed] == [
        (other["thread_id"], "Sorted items again?"),
        (thread, "How many items?"),
    ]
    saved = client.get(f"/library/threads/{thread}").json()
    assert [a["question"] for a in saved] == ["How   many items?", "What items are sorted?"]
    assert client.patch(f"/library/threads/{thread}", json={"title": "Items"}).json()["title"] == "Items"

    assert client.delete(f"/library/answers/{first['id']}").status_code == 204
    assert [a["id"] for a in client.get(f"/library/threads/{thread}").json()] == [second["id"]]
    assert client.delete(f"/library/answers/{first['id']}").status_code == 404

    assert client.delete(f"/library/threads/{thread}").status_code == 204
    assert client.get(f"/library/threads/{thread}").status_code == 404
    assert [t["id"] for t in client.get("/library/threads").json()] == [other["thread_id"]]
    sent = _events(client.post("/library/ask", json=follow).text)
    assert [e["kind"] for e in sent] == ["error"]


def test_a_dictated_question_warns_the_model_of_misheard_terms_but_is_saved_as_said(client: TestClient) -> None:
    pid = add(client, build=False)
    answers = _answers(client)
    answers["chat"] = "Reading 'drop part' as dropout: 0.1 [s0005]."
    said = "What drop part probabilities did they use?"
    sent = _events(client.post(f"/papers/{pid}/chat", json={"question": said, "spoken": True}).text)
    assert sent[-1]["kind"] == "answer"
    asked = answers["chat_requests"][-1].turns[-1].content
    assert "dictated" in asked
    assert asked.endswith(said)
    assert sent[0]["message"]["content"] == said
    cid = sent[0]["message"]["chat_id"]
    assert client.get(f"/papers/{pid}/chats/{cid}").json()[0]["content"] == said

    _events(client.post(f"/papers/{pid}/chat", json={"question": "What dropout did they use?"}).text)
    assert "dictated" not in answers["chat_requests"][-1].turns[-1].content

    answers["chat"] = "One paper sorts [1:s0005]."
    sent = _events(client.post("/library/ask", json={"question": "Which one sorts?", "spoken": True}).text)
    assert "dictated" in answers["chat_requests"][-1].turns[-1].content
    assert sent[-1]["answer"]["question"] == "Which one sorts?"


def test_the_chat_reads_the_readers_notes_after_the_paper(client: TestClient) -> None:
    pid = add(client, build=False)
    answers = _answers(client)
    answers["chat"] = "Your notes say to check the proof."
    doc = {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "x"}]}]}
    client.put(f"/papers/{pid}/notebook", json={"version": 0, "doc": doc, "text": "- [ ] Check the proof"})
    box = {"page": 1, "x0": 1, "y0": 2, "x1": 3, "y1": 4}
    body = {"page": 1, "bboxes": [box], "quote": "Sorting is quick.", "comment": "Is it, though?"}
    client.post(f"/papers/{pid}/annotations", json=body)
    _events(client.post(f"/papers/{pid}/chat", json={"question": "What did I want to check?"}).text)
    document = answers["chat_requests"][-1].document
    paper_end = document.index("THE READER'S OWN NOTES")
    assert "Check the proof" in document[paper_end:]
    assert 'On "Sorting is quick." (page 1): Is it, though?' in document[paper_end:]


def test_the_library_assistant_looks_things_up_before_it_answers(client: TestClient) -> None:
    pid = add(client)
    answers = _answers(client)
    answers["steps"] = [
        ("Let me look.", [("list_papers", {}), ("search_passages", {"query": "items sorted"})]),
        ("", [("paper_overview", {"paper": 1})]),
        ("It sorts 40K items [1:s0005], not [1:s0999].", []),
    ]
    sent = _events(client.post("/library/ask", json={"question": "How many items get sorted?"}).text)
    steps = [(e["index"], e["step"]["label"], e["step"]["result"]) for e in sent if e["kind"] == "step"]
    assert [s[:2] for s in steps[::2]] == [
        (0, "Listed the papers"),
        (1, 'Searched the papers for "items sorted"'),
        (2, f'Read the map of "{client.get(f"/papers/{pid}").json()["title"]}"'),
    ]
    assert all(result for _, _, result in steps[1::2])
    final = sent[-1]
    assert final["kind"] == "answer"
    assert final["answer"]["content"] == f"It sorts 40K items [{pid}:s0005], not."
    assert [c["sentence_id"] for c in final["answer"]["citations"]] == ["s0005"]
    assert final["answer"]["steps"][0]["label"] == "Listed the papers"
    detail = final["answer"]["steps"][1]["detail"]
    assert detail
    assert "[1:" not in detail
    assert "PAPER" not in detail
    thread = final["answer"]["thread_id"]
    assert client.get(f"/library/threads/{thread}").json()[-1]["steps"] == final["answer"]["steps"]

    answers["steps"] = [("Still the same paper [1:s0005].", [])]
    answers.pop("step_requests")
    _events(client.post("/library/ask", json={"question": "And again?", "thread_id": thread}).text)
    turns = answers["step_requests"][0].turns
    assert [t.role for t in turns] == ["user", "assistant", "user"]
    assert turns[1].content == "It sorts 40K items, not."

    answers["steps"] = [("A new conversation [1:s0005].", [])]
    answers.pop("step_requests")
    _events(client.post("/library/ask", json={"question": "Fresh?"}).text)
    assert [t.role for t in answers["step_requests"][0].turns] == ["user"]


def test_changes_the_assistant_proposes_are_made_only_on_apply_and_can_be_undone(client: TestClient) -> None:
    pid = add(client)
    client.post("/folders", json={"path": "Sorting"})
    client.patch(f"/papers/{pid}", json={"collections": ["Sorting"]})
    answers = _answers(client)
    answers["steps"] = [
        ("", [("list_papers", {})]),
        (
            "",
            [
                (
                    "propose_changes",
                    {
                        "changes": [
                            {"paper": 1, "action": "move_to_folder", "value": "Robotics"},
                            {"paper": 1, "action": "add_tag", "value": "fast"},
                        ]
                    },
                )
            ],
        ),
        ("I proposed moving it to Robotics and tagging it fast.", []),
    ]
    sent = _events(client.post("/library/ask", json={"question": "Move the sorting paper to Robotics"}).text)
    answer = sent[-1]["answer"]
    assert answer["proposal"]["state"] == "proposed"
    assert [c["action"] for c in answer["proposal"]["changes"]] == ["move_to_folder", "add_tag"]
    assert client.get(f"/papers/{pid}").json()["collections"] == ["Sorting"]

    applied = client.post(f"/library/answers/{answer['id']}/apply").json()
    assert applied["proposal"]["state"] == "applied"
    assert applied["proposal"]["before"] == {pid: {"collections": ["Sorting"], "tags": []}}
    paper = client.get(f"/papers/{pid}").json()
    assert (paper["collections"], paper["tags"]) == (["Robotics"], ["fast"])
    assert "Robotics" in client.get("/folders").json()
    assert client.post(f"/library/answers/{answer['id']}/apply").status_code == 409

    assert client.post(f"/library/answers/{answer['id']}/undo").json()["proposal"]["state"] == "undone"
    paper = client.get(f"/papers/{pid}").json()
    assert (paper["collections"], paper["tags"]) == (["Sorting"], [])
    assert client.get(f"/library/threads/{answer['thread_id']}").json()[-1]["proposal"]["state"] == "undone"
    assert client.post(f"/library/answers/{answer['id']}/undo").status_code == 409
    assert client.post("/library/answers/nope/apply").status_code == 404


def test_papers_the_assistant_finds_outside_the_library_come_back_as_suggestions(client: TestClient) -> None:
    add(client)
    answers = _answers(client)
    answers["steps"] = [
        ("", [("find_papers", {"query": "radix sort"})]),
        ("", [("suggest_papers", {"papers": [{"candidate": "C1", "why": "It scales radix sort"}]})]),
        ("One paper on arXiv looks worth reading.", []),
    ]
    sent = _events(client.post("/library/ask", json={"question": "Find me work on radix sort"}).text)
    labels = [e["step"]["label"] for e in sent if e["kind"] == "step"]
    assert labels[0] == 'Searched arXiv and OpenAlex for "radix sort"'
    answer = sent[-1]["answer"]
    assert [(s["title"], s["arxiv_id"], s["why"]) for s in answer["suggestions"]] == [
        ("Radix sorting at scale", "2501.00001", "It scales radix sort")
    ]
    kept = client.get(f"/library/threads/{answer['thread_id']}").json()[-1]
    assert kept["suggestions"] == answer["suggestions"]


CARDS_ASKED = {
    "redacted": [
        {"sentence_id": "s0005", "hidden": "2.5 seconds"},
        {"sentence_id": "s0006", "hidden": "no such words"},
    ],
    "traits": [{"sentence_id": "s0006", "text": "Needs twice the memory of its baseline"}],
    "challenges": [
        {"sentence_ids": ["s0006"], "challenge": "What is the cost?", "points": ["It needs twice the memory"]}
    ],
}


def test_asking_the_chat_for_questions_makes_cards(client: TestClient) -> None:
    pid = add(client)
    answers = client.app.state.library.selector.answers  # type: ignore[attr-defined]
    asked: list[str] = []

    def write(request: Any) -> dict[str, Any]:
        asked.append(request.instructions)
        return CARDS_ASKED

    answers |= {"chat": "[[cards 2: how fast it sorts [s0005]]]", "CardsOut": write}
    sent = _events(client.post(f"/papers/{pid}/chat", json={"question": "Quiz me on speed"}).text)
    kinds = [e["kind"] for e in sent]
    assert "text" not in kinds
    assert kinds[-2:] == ["cards", "answer"]
    assert "how fast it sorts [s0005]" in asked[0]
    message = sent[-1]["message"]
    assert message["content"] == "Here are 2 questions for you."
    deck = client.get(f"/papers/{pid}/cards", params={"today": "2026-12-16"}).json()
    kept = {c["id"]: c["kind"] for c in deck["cards"]}
    assert [kept[i] for i in message["cards"]] == ["redacted", "defend"]
    assert not deck["written"]

    # A later request sees what was really replied, so the model does not just claim to have made cards.
    answers["chat"] = "It takes 2.5 seconds [s0005]."
    again = {"question": "How fast?", "chat_id": message["chat_id"]}
    assert _events(client.post(f"/papers/{pid}/chat", json=again).text)[-1]["message"]["cards"] == []
    assert answers["chat_requests"][-1].turns[1].content == "[[cards 2: Quiz me on speed]]"

    answers |= {"chat": "Sure.\n[[cards: zebras]]", "CardsOut": {}}
    sent = _events(client.post(f"/papers/{pid}/chat", json={"question": "Quiz me on zebras"}).text)
    assert sent[-1]["message"]["content"].startswith("I couldn't set a question")


def test_an_answer_worth_remembering_offers_a_question(client: TestClient) -> None:
    pid = add(client)
    answers = _answers(client)
    answers["chat"] = "It takes 2.5 seconds [s0005].\n[[study: the sorting speed]]"
    sent = _events(client.post(f"/papers/{pid}/chat", json={"question": "How quick is it overall?"}).text)
    assert "".join(e["text"] for e in sent if e["kind"] == "text").strip() == "It takes 2.5 seconds [s0005]."
    message = sent[-1]["message"]
    assert (message["content"], message["study"]) == ("It takes 2.5 seconds [s0005].", "the sorting speed")

    requests: list[Any] = []

    def write(request: Any) -> dict[str, Any]:
        requests.append(request)
        return CARDS_ASKED

    answers["CardsOut"] = write
    talked = len(answers["chat_requests"])
    selector = client.app.state.library.selector  # type: ignore[attr-defined]
    selector.stages.clear()
    taken = {"question": "Quiz me on the sorting speed", "chat_id": message["chat_id"]}
    made = _events(client.post(f"/papers/{pid}/chat", json=taken).text)[-1]["message"]
    assert len(made["cards"]) == 1
    assert len(answers["chat_requests"]) == talked
    assert "the sorting speed [s0005]" in requests[0].instructions
    assert selector.stages == [Stage.CHAT, Stage.CHAT]

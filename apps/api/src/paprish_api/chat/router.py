"""Conversations about one paper; answers are written in the background and saved with the paper."""

import asyncio
import json
import re
from collections import defaultdict
from collections.abc import AsyncIterator
from typing import Annotated

import structlog
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.sse import EventSourceResponse

from papergraph import (
    AssistantStep,
    ChatAsk,
    ChatEvent,
    ChatMessage,
    ChatRename,
    ChatSuggestions,
    ChatThread,
    DocModel,
    LibraryAnswer,
    LibraryAsk,
    LibraryChange,
    LibraryEvent,
    LibraryProposal,
    LibraryThread,
    PaperFiling,
    PaperGraph,
)
from paprish_api.chat.turns import ChatTurns, StillAnsweringError, Turn, UnknownChatError
from paprish_api.deps import Db, Existing, Lib
from paprish_llm import ChatTurn, Thought, ToolsUnsupportedError
from paprish_pipeline import assistant
from paprish_pipeline import chat as one_paper
from paprish_pipeline import library as across

log = structlog.get_logger()

router = APIRouter(tags=["chat"])

# Earlier library answers sent as the conversation, so a follow-up question can lean on them.
HISTORY = 3
CITED = re.compile(r"\s*\[[0-9a-z_-]+:s\d{4}\]")

# One model call per paper at a time, however many panels ask at once.
_suggesting: defaultdict[str, asyncio.Lock] = defaultdict(asyncio.Lock)


def get_turns(request: Request, library: Lib) -> ChatTurns:
    turns: ChatTurns = request.app.state.turns
    return turns


Turns = Annotated[ChatTurns, Depends(get_turns)]


async def parsed(db: Db, paper: Existing) -> DocModel:
    """Checked before the stream starts, while an error can still be an HTTP status."""
    doc = await db.papers.document(paper.id)
    if doc is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "The paper is not read yet. Try again in a moment.")
    return doc


async def thread(db: Db, paper: Existing, chat_id: str) -> ChatThread:
    found = await db.chat.thread(paper.id, chat_id)
    if found is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such conversation")
    return found


async def started(turns: Turns, paper: Existing, doc: Annotated[DocModel, Depends(parsed)], body: ChatAsk) -> Turn:
    try:
        return await turns.ask(paper.id, doc, body)
    except UnknownChatError:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such conversation") from None
    except StillAnsweringError:
        raise HTTPException(status.HTTP_409_CONFLICT, "Still answering the last question.") from None


Thread = Annotated[ChatThread, Depends(thread)]


@router.get("/papers/{paper_id}/chats")
async def list_chats(db: Db, paper: Existing) -> list[ChatThread]:
    return await db.chat.threads(paper.id)


@router.get("/papers/{paper_id}/chat/suggestions")
async def suggestions(
    db: Db, turns: Turns, paper: Existing, doc: Annotated[DocModel, Depends(parsed)]
) -> ChatSuggestions:
    """First questions about this paper, made once per map and kept beside its PDF."""
    kept = db.papers.pdf_path(paper.id).with_name("suggestions.json")
    key = f"map {paper.graph_version or 0}"
    async with _suggesting[paper.id]:
        if kept.exists():
            saved = json.loads(kept.read_text())
            if saved.get("key") == key:
                return ChatSuggestions(questions=saved["questions"])
        graph = await db.maps.get(paper.id) if paper.graph_version else None
        try:
            questions = await one_paper.suggest(doc, graph, turns.selector())
        except Exception:
            log.warning("could not suggest questions", paper_id=paper.id, exc_info=True)
            return ChatSuggestions(questions=[])
        if questions:
            kept.parent.mkdir(parents=True, exist_ok=True)
            kept.write_text(json.dumps({"key": key, "questions": questions}))
        return ChatSuggestions(questions=questions)


@router.get("/papers/{paper_id}/chats/{chat_id}")
async def get_chat(db: Db, chat: Thread) -> list[ChatMessage]:
    return await db.chat.messages(chat.id)


@router.patch("/papers/{paper_id}/chats/{chat_id}")
async def rename_chat(db: Db, paper: Existing, chat: Thread, body: ChatRename) -> ChatThread:
    await db.chat.rename(chat.id, body.title)
    renamed = await db.chat.thread(paper.id, chat.id)
    assert renamed is not None
    return renamed


@router.delete("/papers/{paper_id}/chats/{chat_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_chat(db: Db, turns: Turns, chat: Thread) -> None:
    await turns.stop(chat.id)
    await db.chat.remove(chat.id)


@router.delete("/papers/{paper_id}/chats/{chat_id}/messages/{message_id}", status_code=status.HTTP_204_NO_CONTENT)
async def rewind_chat(db: Db, turns: Turns, chat: Thread, message_id: str) -> None:
    """Takes back a question and all that followed, to ask it again or ask something else."""
    if turns.running_in(chat.id):
        raise HTTPException(status.HTTP_409_CONFLICT, "Still answering the last question.")
    if not await db.chat.rewind(chat.id, message_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such message")


@router.post("/papers/{paper_id}/chats/{chat_id}/stop", status_code=status.HTTP_204_NO_CONTENT)
async def stop_answer(turns: Turns, chat: Thread) -> None:
    await turns.stop(chat.id)


@router.get("/papers/{paper_id}/chats/{chat_id}/answer", response_class=EventSourceResponse)
async def follow_answer(turns: Turns, chat: Thread) -> AsyncIterator[ChatEvent]:
    """Joins the answer being written: what is written so far, then the rest. Ends at once if none is."""
    if turn := turns.running_in(chat.id):
        async for event in turns.follow(turn):
            yield event


@router.post("/papers/{paper_id}/chat", response_class=EventSourceResponse)
async def ask(turns: Turns, turn: Annotated[Turn, Depends(started)]) -> AsyncIterator[ChatEvent]:
    """Streams the question as saved, then the answer as it is written. Leaving does not stop the answer."""
    yield ChatEvent(kind="question", message=turn.question)
    async for event in turns.follow(turn, from_start=True):
        yield event


@router.post("/library/ask", response_class=EventSourceResponse)
async def ask_library(db: Db, library: Lib, body: LibraryAsk) -> AsyncIterator[LibraryEvent]:
    """The assistant looks things up with tools and streams its answer; a model without tools answers once."""
    question = one_paper.dictated(body.question) if body.spoken else body.question
    earlier: list[LibraryAnswer] = []
    if body.thread_id:
        if await db.library_answers.thread(body.thread_id) is None:
            yield LibraryEvent(kind="error", text="That conversation was deleted. Start a new one.")
            return
        earlier = await db.library_answers.answers(body.thread_id)
    records = await db.papers.search()

    async def graph(paper_id: str) -> PaperGraph | None:
        raw = await db.maps.get(paper_id)
        return PaperGraph.model_validate(raw) if raw else None

    source = assistant.Source(
        records, db.papers.document, graph, library.nearest, await db.folders.paths(), library.discover
    )
    shelf = assistant.Shelf(source)
    history = [
        turn
        for a in earlier[-HISTORY:]
        for turn in (ChatTurn("user", a.question), ChatTurn("assistant", CITED.sub("", a.content)))
    ]
    steps: list[AssistantStep] = []
    written: list[str] = []
    thought: list[str] = []
    try:
        async for event in assistant.answer(question, history, shelf, library.selector):
            match event:
                case Thought():
                    thought.append(event.text)
                    yield LibraryEvent(kind="thinking", text=event.text)
                case str():
                    written.append(event)
                    yield LibraryEvent(kind="text", text=event)
                case assistant.Using():
                    steps.append(AssistantStep(label=event.label))
                    written.clear()
                    yield LibraryEvent(kind="step", step=steps[-1], index=event.index)
                case assistant.Used():
                    steps[event.index] = AssistantStep(
                        label=event.label, result=event.result, error=event.error, detail=event.detail
                    )
                    yield LibraryEvent(kind="step", step=steps[event.index], index=event.index)
                case assistant.Done():
                    if not event.text:
                        yield LibraryEvent(kind="error", text="The model gave no answer. Try asking again.")
                        return
                    answer = LibraryAnswer(
                        content=event.text,
                        citations=shelf.citations(event.text),
                        papers=len({pid for pid, _ in shelf.shown}),
                        model=event.model,
                        steps=steps,
                        thinking="".join(thought) or None,
                        proposal=LibraryProposal(changes=shelf.proposed) if shelf.proposed else None,
                        suggestions=shelf.suggested,
                    )
                    yield LibraryEvent(kind="answer", answer=await _keep(db, body, answer))
        return
    except ToolsUnsupportedError as exc:
        if steps or written:
            yield LibraryEvent(kind="error", text=f"The model could not answer: {exc}")
            return
        log.info("library answer without tools", reason=str(exc))
    except Exception as exc:
        yield LibraryEvent(kind="error", text=f"The model could not answer: {exc}")
        return
    async for once in _answer_once(db, library, body, question):
        yield once


async def _keep(db: Db, body: LibraryAsk, answer: LibraryAnswer) -> LibraryAnswer:
    """Saves the answer in its conversation, starting one named by the question if it is the first."""
    thread_id = body.thread_id or (await db.library_answers.start(body.question)).id
    return await db.library_answers.add(thread_id, body.question, answer)


async def _answer_once(db: Db, library: Lib, body: LibraryAsk, question: str) -> AsyncIterator[LibraryEvent]:
    """One search, one answer: for models that cannot call tools."""
    papers = []
    for p in await db.papers.search():
        if p.has_document and (doc := await db.papers.document(p.id)):
            papers.append(across.Paper(p.id, p.title, doc))
    passages = across.search(papers, question, meaning=await library.nearest(papers, question))
    if not passages.papers:
        yield LibraryEvent(kind="error", text="No paper in the library mentions those words. Try other words.")
        return
    model, pieces = across.ask(passages, question, library.selector)
    written: list[str] = []
    thought: list[str] = []
    try:
        async for piece in pieces:
            if isinstance(piece, Thought):
                thought.append(piece.text)
                yield LibraryEvent(kind="thinking", text=piece.text)
            else:
                written.append(piece)
                yield LibraryEvent(kind="text", text=piece)
    except Exception as exc:
        yield LibraryEvent(kind="error", text=f"The model could not answer: {exc}")
        return
    text = across.clean("".join(written), passages)
    if not text:
        yield LibraryEvent(kind="error", text="The model gave no answer. Try asking again.")
        return
    answer = LibraryAnswer(
        content=text,
        citations=across.citations(text, papers),
        papers=len(passages.papers),
        model=model,
        thinking="".join(thought) or None,
    )
    yield LibraryEvent(kind="answer", answer=await _keep(db, body, answer))


@router.post("/library/answers/{answer_id}/apply")
async def apply_proposal(db: Db, answer_id: str) -> LibraryAnswer:
    """Makes the changes an answer proposed, remembering how each paper was filed so they can be undone."""
    answer, proposal = await _proposal(db, answer_id, "proposed")
    papers = {p.id: p for p in await db.papers.search()}
    before: dict[str, PaperFiling] = {}
    for change in proposal.changes:
        p = papers.get(change.paper_id)
        if p is None:
            continue
        before.setdefault(p.id, PaperFiling(collections=p.collections, tags=p.tags))
        folders, tags = filed(p.collections, p.tags, change)
        if folders != p.collections:
            for f in folders:
                await db.folders.add(f)
        papers[p.id] = p.model_copy(update={"collections": folders, "tags": tags})
        await db.papers.update(p.id, collections=folders, tags=tags)
    done = answer.model_copy(update={"proposal": proposal.model_copy(update={"state": "applied", "before": before})})
    await db.library_answers.put(done)
    return done


@router.post("/library/answers/{answer_id}/undo")
async def undo_proposal(db: Db, answer_id: str) -> LibraryAnswer:
    """Files each changed paper as it was just before the changes were applied."""
    answer, proposal = await _proposal(db, answer_id, "applied")
    known = {p.id for p in await db.papers.search()}
    for pid, was in proposal.before.items():
        if pid in known:
            await db.papers.update(pid, collections=was.collections, tags=was.tags)
    done = answer.model_copy(update={"proposal": proposal.model_copy(update={"state": "undone"})})
    await db.library_answers.put(done)
    return done


async def _proposal(db: Db, answer_id: str, state: str) -> tuple[LibraryAnswer, LibraryProposal]:
    answer = await db.library_answers.get(answer_id)
    if answer is None or answer.proposal is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such proposal")
    if answer.proposal.state != state:
        raise HTTPException(status.HTTP_409_CONFLICT, f"These changes are already {answer.proposal.state}.")
    return answer, answer.proposal


def filed(folders: list[str], tags: list[str], change: LibraryChange) -> tuple[list[str], list[str]]:
    """A paper's folders and tags after one change."""
    match change.action:
        case "move_to_folder":
            return [change.value], tags
        case "add_to_folder":
            return list(dict.fromkeys([*folders, change.value])), tags
        case "remove_from_folder":
            return [f for f in folders if f != change.value], tags
        case "add_tag":
            return folders, list(dict.fromkeys([*tags, change.value]))
        case "remove_tag":
            return folders, [t for t in tags if t != change.value]


@router.get("/library/threads")
async def library_threads(db: Db) -> list[LibraryThread]:
    """Conversations with the library assistant, the latest first."""
    return await db.library_answers.threads()


async def _library_thread(db: Db, thread_id: str) -> LibraryThread:
    thread = await db.library_answers.thread(thread_id)
    if thread is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such conversation")
    return thread


@router.get("/library/threads/{thread_id}")
async def library_thread(db: Db, thread_id: str) -> list[LibraryAnswer]:
    await _library_thread(db, thread_id)
    return await db.library_answers.answers(thread_id)


@router.patch("/library/threads/{thread_id}")
async def rename_library_thread(db: Db, thread_id: str, body: ChatRename) -> LibraryThread:
    await _library_thread(db, thread_id)
    await db.library_answers.rename(thread_id, body.title)
    return await _library_thread(db, thread_id)


@router.delete("/library/threads/{thread_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_library_thread(db: Db, thread_id: str) -> None:
    if not await db.library_answers.drop(thread_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such conversation")


@router.delete("/library/answers/{answer_id}", status_code=status.HTTP_204_NO_CONTENT)
async def forget_library_answer(db: Db, answer_id: str) -> None:
    if not await db.library_answers.delete(answer_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such answer")

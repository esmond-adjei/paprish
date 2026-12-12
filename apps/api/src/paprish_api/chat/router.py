"""Conversations about one paper; answers are written in the background and saved with the paper."""

from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.sse import EventSourceResponse

from papergraph import (
    ChatAsk,
    ChatEvent,
    ChatMessage,
    ChatRename,
    ChatThread,
    DocModel,
    LibraryAnswer,
    LibraryAsk,
    LibraryEvent,
)
from paprish_api.chat.turns import ChatTurns, StillAnsweringError, Turn, UnknownChatError
from paprish_api.deps import Db, Existing, Lib
from paprish_llm import Thought
from paprish_pipeline import library as across

router = APIRouter(tags=["chat"])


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
    """Finds the best passages across every read paper and streams an answer from them; it is not saved."""
    papers = []
    for p in await db.papers.search():
        if p.has_document and (doc := await db.papers.document(p.id)):
            papers.append(across.Paper(p.id, p.title, doc))
    passages = across.search(papers, body.question)
    if not passages.papers:
        yield LibraryEvent(kind="error", text="No paper in the library mentions those words. Try other words.")
        return
    model, pieces = across.ask(passages, body.question, library.selector)
    written: list[str] = []
    try:
        async for piece in pieces:
            if isinstance(piece, Thought):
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
        content=text, citations=across.citations(text, papers), papers=len(passages.papers), model=model
    )
    yield LibraryEvent(kind="answer", answer=answer)

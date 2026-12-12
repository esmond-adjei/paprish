"""Questions about one paper, answered as they are written and saved with the paper."""

from collections.abc import AsyncIterator
from typing import Annotated

import anyio
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.sse import EventSourceResponse

from papergraph import ChatAsk, ChatEvent, ChatMessage, DocModel
from paprish_api.routes import Existing, Lib
from paprish_llm import ChatTurn, Thought
from paprish_pipeline import chat

router = APIRouter(tags=["chat"])


async def parsed(library: Lib, paper: Existing) -> DocModel:
    """Checked before the stream starts, while an error can still be an HTTP status."""
    doc = await library.store.document(paper.id)
    if doc is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "The paper is not read yet. Try again in a moment.")
    return doc


Parsed = Annotated[DocModel, Depends(parsed)]


@router.get("/papers/{paper_id}/chat")
async def get_chat(library: Lib, paper: Existing) -> list[ChatMessage]:
    return await library.store.chat(paper.id)


@router.delete("/papers/{paper_id}/chat", status_code=status.HTTP_204_NO_CONTENT)
async def clear_chat(library: Lib, paper: Existing) -> None:
    await library.store.clear_chat(paper.id)


@router.post("/papers/{paper_id}/chat", response_class=EventSourceResponse)
async def ask(library: Lib, paper: Existing, doc: Parsed, body: ChatAsk) -> AsyncIterator[ChatEvent]:
    """Streams the question as saved, then the answer's text as it comes, then the saved answer."""
    history = [
        ChatTurn(m.role, chat.question_with_context(m.content, None, m.context) if m.role == "user" else m.content)
        for m in await library.store.chat(paper.id)
    ]
    store = library.store
    question = await store.add_chat(paper.id, "user", body.question, context=body.context)
    yield ChatEvent(kind="question", message=question)

    prompt = chat.question_with_context(body.question, body.context_kind, body.context)
    model, pieces = chat.ask(doc, history, prompt, library.selector)
    written: list[str] = []
    thoughts: list[str] = []
    saved: ChatMessage | None = None
    failure: str | None = None
    try:
        async for piece in pieces:
            if isinstance(piece, Thought):
                thoughts.append(piece.text)
                yield ChatEvent(kind="thinking", text=piece.text)
            else:
                written.append(piece)
                yield ChatEvent(kind="text", text=piece)
    except Exception as exc:
        failure = f"The model could not answer: {exc}"
    finally:
        # Shielded so a reader who stops an answer keeps what was written, and no question is left unanswered.
        with anyio.CancelScope(shield=True):
            if written:
                text = chat.clean("".join(written), doc)
                saved = await store.add_chat(
                    paper.id,
                    "assistant",
                    text,
                    citations=chat.citations(text, doc),
                    model=model,
                    thinking="".join(thoughts).strip() or None,
                )
            else:
                await store.delete_chat(paper.id, question.id)
    if saved is not None:
        yield ChatEvent(kind="answer", message=saved)
    elif failure is None:
        failure = "The model gave no answer. Try asking again."
    if failure is not None:
        yield ChatEvent(kind="error", text=failure)

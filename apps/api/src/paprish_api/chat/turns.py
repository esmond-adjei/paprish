"""Answers run apart from the request that asked, so a reader who reloads or leaves comes back to them."""

import asyncio
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field

import structlog

from papergraph import ChatAsk, ChatEvent, ChatMessage, DocModel
from paprish_api.stores import Stores
from paprish_llm import ChatTurn, ModelSelector, Stage, Thought
from paprish_pipeline import chat
from paprish_pipeline.mapanswer import MAP_MODEL, answer_from_map

log = structlog.get_logger()

SAVE_EVERY = 1.0
NO_CARDS = (
    "I couldn't set a question about that with an answer in the paper. Try naming another part of it, or ask for fewer."
)

# Writes cards about something in a paper, so many at most, and gives their ids.
type WriteCards = Callable[[str, DocModel, str, int], Awaitable[list[str]]]


class UnknownChatError(LookupError):
    pass


class StillAnsweringError(RuntimeError):
    pass


@dataclass
class Turn:
    question: ChatMessage
    answer: ChatMessage
    written: list[str] = field(default_factory=list)
    thoughts: list[str] = field(default_factory=list)
    log: list[ChatEvent] = field(default_factory=list)
    finished: bool = False
    # Set once the answer is being saved or stopped, as a second cancel would interrupt the save.
    ending: bool = False
    listeners: set[asyncio.Queue[ChatEvent | None]] = field(default_factory=set)
    task: asyncio.Task[None] | None = None

    def so_far(self) -> tuple[str, str | None]:
        return "".join(self.written), "".join(self.thoughts).strip() or None

    def publish(self, event: ChatEvent | None) -> None:
        if event is None:
            self.finished = True
        else:
            self.log.append(event)
        for queue in self.listeners:
            queue.put_nowait(event)


def _made(count: int) -> str:
    if not count:
        return NO_CARDS
    return "Here is a question for you." if count == 1 else f"Here are {count} questions for you."


async def _once(text: str) -> AsyncIterator[str | Thought]:
    yield text


class ChatTurns:
    def __init__(self, stores: Stores, selector: Callable[[], ModelSelector], write_cards: WriteCards) -> None:
        self.stores = stores
        self.write_cards = write_cards
        self.selector = selector
        self.running: dict[str, Turn] = {}
        self._starting: set[str] = set()

    async def ask(self, paper_id: str, doc: DocModel, body: ChatAsk) -> Turn:
        """Saves the question and starts the answer; it goes on whether or not anyone follows it."""
        chat_id = body.chat_id
        if chat_id is None:
            return await self._ask(paper_id, doc, body)
        if chat_id in self.running or chat_id in self._starting:
            raise StillAnsweringError(chat_id)
        self._starting.add(chat_id)
        try:
            return await self._ask(paper_id, doc, body)
        finally:
            self._starting.discard(chat_id)

    async def _ask(self, paper_id: str, doc: DocModel, body: ChatAsk) -> Turn:
        store = self.stores.chat
        if body.chat_id is None:
            chat_id, history, earlier = (await store.start(paper_id, body.question)).id, [], []
        else:
            if await store.thread(paper_id, body.chat_id) is None:
                raise UnknownChatError(body.chat_id)
            chat_id = body.chat_id
            earlier = [m for m in await store.messages(chat_id) if m.status == "done"]
            history = self._history(earlier)
        question = await store.add(paper_id, chat_id, "user", body.question, context=body.context)
        prompt = chat.question_with_context(body.question, body.context_kind, body.context)
        if body.spoken:
            prompt = chat.dictated(prompt)
        # A plain question for a number the map already holds needs no model.
        known = (
            None if body.image or body.context else answer_from_map(body.question, await self.stores.maps.get(paper_id))
        )
        if offer := self._offer(body.question, earlier):
            model, pieces = str(self.selector().for_stage(Stage.CHAT)[1].ref), _once(offer)
        elif known:
            model, pieces = MAP_MODEL, _once(known)
        else:
            notes = await self._notes(paper_id)
            model, pieces = chat.ask(doc, history, prompt, self.selector(), body.image, notes)
        answer = await store.add(paper_id, chat_id, "assistant", "", status="writing", model=model)
        turn = Turn(question, answer)
        self.running[chat_id] = turn
        turn.task = asyncio.create_task(self._run(turn, doc, model, pieces))
        return turn

    @staticmethod
    def _offer(question: str, earlier: list[ChatMessage]) -> str | None:
        """An offered question taken up needs no model to understand it."""
        for m in reversed(earlier):
            if m.study and question.strip() == chat.quiz_request(m.study):
                return chat.cards_line(m.study + "".join(f" [{c.sentence_id}]" for c in m.citations), 1)
        return None

    @staticmethod
    def _history(messages: list[ChatMessage]) -> list[ChatTurn]:
        turns: list[ChatTurn] = []
        for m in messages:
            if m.role == "user":
                turns.append(ChatTurn("user", chat.question_with_context(m.content, None, m.context)))
            elif m.cards:
                # Shown what it really replied, the model does so again instead of claiming to have made cards.
                asked = turns[-1].content if turns else "the paper"
                turns.append(ChatTurn("assistant", chat.cards_line(asked, len(m.cards))))
            else:
                turns.append(
                    ChatTurn("assistant", f"{m.content}\n{chat.study_line(m.study)}" if m.study else m.content)
                )
        return turns

    async def _notes(self, paper_id: str) -> str:
        """The paper's notebook, then each highlight the reader commented on."""
        notebook = await self.stores.notes.for_paper(paper_id)
        parts = [notebook.text] if notebook and notebook.text.strip() else []
        parts += [
            f'On "{a.quote}" (page {a.page}): {a.comment}'
            for a in await self.stores.annotations.for_paper(paper_id)
            if a.kind == "highlight" and a.comment
        ]
        return "\n\n".join(parts)

    def running_in(self, chat_id: str) -> Turn | None:
        return self.running.get(chat_id)

    async def follow(self, turn: Turn, *, from_start: bool = False) -> AsyncIterator[ChatEvent]:
        """Every piece from the start, or the answer so far in one event, then each piece as it comes until saved."""
        queue: asyncio.Queue[ChatEvent | None] = asyncio.Queue()
        if from_start:
            backlog = list(turn.log)
        else:
            content, thinking = turn.so_far()
            backlog = [
                ChatEvent(
                    kind="writing", message=turn.answer.model_copy(update={"content": content, "thinking": thinking})
                )
            ]
            backlog += [e for e in turn.log if e.kind in ("cards", "answer", "error")]
        if not turn.finished:
            turn.listeners.add(queue)
        try:
            for event in backlog:
                yield event
            while not turn.finished or not queue.empty():
                if (piece := await queue.get()) is None:
                    break
                yield piece
        finally:
            turn.listeners.discard(queue)

    async def stop(self, chat_id: str) -> None:
        turn = self.running.get(chat_id)
        if turn and turn.task:
            if not turn.ending:
                turn.ending = True
                turn.task.cancel()
            await asyncio.wait([turn.task])

    async def stop_paper(self, paper_id: str) -> None:
        for chat_id in [c for c, turn in self.running.items() if turn.answer.paper_id == paper_id]:
            await self.stop(chat_id)

    async def shutdown(self) -> None:
        for chat_id in list(self.running):
            await self.stop(chat_id)

    async def recover(self) -> None:
        """Answers cut off by a restart keep what was written; ones that had not begun take their question away."""
        store = self.stores.chat
        for answer in await store.interrupted():
            if answer.content:
                doc = await self.stores.papers.document(answer.paper_id)
                text = chat.clean(answer.content, doc) if doc else answer.content
                await store.finish(
                    answer.id,
                    text,
                    citations=chat.citations(text, doc) if doc else [],
                    figures=chat.figures(text, doc) if doc else [],
                    model=answer.model or "",
                    thinking=answer.thinking,
                )
            else:
                question = await store.question_before(answer)
                await store.delete(answer.id, *([question.id] if question else []))
                await store.remove_if_empty(answer.chat_id)

    async def _run(self, turn: Turn, doc: DocModel, model: str, pieces: AsyncIterator[str | Thought]) -> None:
        store = self.stores.chat
        failure: str | None = None
        stopped = False
        cards: list[str] = []
        study: str | None = None
        raw = ""
        saved_at = time.monotonic()
        try:
            async for piece in pieces:
                if isinstance(piece, Thought):
                    turn.thoughts.append(piece.text)
                    turn.publish(ChatEvent(kind="thinking", text=piece.text))
                else:
                    shown = chat.shown_until(raw)
                    raw += piece
                    if new := raw[shown : chat.shown_until(raw)]:
                        turn.written.append(new)
                        turn.publish(ChatEvent(kind="text", text=new))
                if time.monotonic() - saved_at >= SAVE_EVERY:
                    saved_at = time.monotonic()
                    await store.write(turn.answer.id, *turn.so_far())
            if wanted := chat.cards_wanted(raw):
                turn.written.clear()
                turn.publish(ChatEvent(kind="cards"))
                cards = await self.write_cards(turn.answer.paper_id, doc, *wanted)
                turn.written.append(_made(len(cards)))
            else:
                text, study = chat.studied(raw)
                turn.written[:] = [text]
        except asyncio.CancelledError:
            stopped = True
        except Exception as exc:
            log.warning("answer failed", chat_id=turn.answer.chat_id, error=str(exc))
            failure = f"The model couldn't answer: {exc}"
        turn.ending = True
        try:
            content, thinking = turn.so_far()
            if content:
                text = chat.clean(content, doc)
                saved = await store.finish(
                    turn.answer.id,
                    text,
                    citations=chat.citations(text, doc),
                    figures=chat.figures(text, doc),
                    model=model,
                    thinking=thinking,
                    cards=cards,
                    study=study,
                )
                if saved:
                    turn.publish(ChatEvent(kind="answer", message=saved))
            else:
                await store.delete(turn.question.id, turn.answer.id)
                await store.remove_if_empty(turn.answer.chat_id)
                failure = failure or ("Stopped before the answer began." if stopped else None)
                failure = failure or "The model gave no answer. Try asking again."
            if failure:
                turn.publish(ChatEvent(kind="error", text=failure))
        except Exception:
            log.exception("could not save an answer", chat_id=turn.answer.chat_id)
        finally:
            self.running.pop(turn.answer.chat_id, None)
            turn.publish(None)

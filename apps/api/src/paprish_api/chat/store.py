from sqlalchemy import delete, exists, false, insert, select, update

from papergraph import ChatCitation, ChatFigure, ChatMessage, ChatThread
from paprish_api.db import Database, new_id, utcnow
from paprish_api.tables import chat_messages, chats

TITLE_CHARS = 80
_m = chat_messages.c
_THREAD = select(chats, exists().where(_m.chat_id == chats.c.id, _m.status == "writing").label("writing"))


def title_from(question: str) -> str:
    line = " ".join(question.split())
    return line if len(line) <= TITLE_CHARS else line[: TITLE_CHARS - 3].rstrip() + "..."


class ChatStore:
    def __init__(self, db: Database) -> None:
        self.db = db

    async def threads(self, paper_id: str) -> list[ChatThread]:
        rows = await self.db.all(_THREAD.where(chats.c.paper_id == paper_id).order_by(chats.c.updated_at.desc()))
        return [ChatThread.model_validate(dict(r)) for r in rows]

    async def thread(self, paper_id: str, chat_id: str) -> ChatThread | None:
        row = await self.db.one(_THREAD.where(chats.c.paper_id == paper_id, chats.c.id == chat_id))
        return ChatThread.model_validate(dict(row)) if row else None

    async def start(self, paper_id: str, question: str) -> ChatThread:
        row = await self.db.one(
            insert(chats)
            .values(id=new_id(), paper_id=paper_id, title=title_from(question))
            .returning(chats, false().label("writing"))
        )
        assert row is not None
        return ChatThread.model_validate(dict(row))

    async def rename(self, chat_id: str, title: str) -> None:
        await self.db.run(update(chats).where(chats.c.id == chat_id).values(title=title.strip()))

    async def remove_if_empty(self, chat_id: str) -> None:
        await self.db.run(delete(chats).where(chats.c.id == chat_id, ~exists().where(_m.chat_id == chat_id)))

    async def remove(self, chat_id: str) -> None:
        await self.db.run(delete(chats).where(chats.c.id == chat_id))

    async def messages(self, chat_id: str) -> list[ChatMessage]:
        rows = await self.db.all(select(chat_messages).where(_m.chat_id == chat_id).order_by(_m.created_at))
        return [ChatMessage.model_validate(dict(r)) for r in rows]

    async def add(
        self,
        paper_id: str,
        chat_id: str,
        role: str,
        content: str,
        *,
        context: str | None = None,
        status: str = "done",
        model: str | None = None,
    ) -> ChatMessage:
        async with self.db.begin() as conn:
            added = await conn.execute(
                insert(chat_messages)
                .values(
                    id=new_id(),
                    paper_id=paper_id,
                    chat_id=chat_id,
                    role=role,
                    content=content,
                    context=context,
                    status=status,
                    model=model,
                )
                .returning(chat_messages)
            )
            row = added.mappings().one()
            await conn.execute(update(chats).where(chats.c.id == chat_id).values(updated_at=utcnow()))
        return ChatMessage.model_validate(dict(row))

    async def write(self, message_id: str, content: str, thinking: str | None) -> None:
        """Saves an answer so far, so it survives the server stopping mid-answer."""
        await self.db.run(update(chat_messages).where(_m.id == message_id).values(content=content, thinking=thinking))

    async def finish(
        self,
        message_id: str,
        content: str,
        *,
        citations: list[ChatCitation],
        figures: list[ChatFigure],
        model: str,
        thinking: str | None,
        cards: list[str] | None = None,
        study: str | None = None,
    ) -> ChatMessage | None:
        """None when the paper or conversation was deleted while the answer was written."""
        row = await self.db.one(
            update(chat_messages)
            .where(_m.id == message_id)
            .values(
                content=content,
                citations=[c.model_dump() for c in citations],
                figures=[f.model_dump() for f in figures],
                model=model,
                thinking=thinking,
                cards=cards or [],
                study=study,
                status="done",
            )
            .returning(chat_messages)
        )
        return ChatMessage.model_validate(dict(row)) if row else None

    async def rewind(self, chat_id: str, message_id: str) -> bool:
        """Deletes a message and everything said after it; false if it is not in this conversation."""
        at = await self.db.value(select(_m.created_at).where(_m.id == message_id, _m.chat_id == chat_id))
        if at is None:
            return False
        await self.db.run(delete(chat_messages).where(_m.chat_id == chat_id, _m.created_at >= at))
        return True

    async def delete(self, *message_ids: str) -> None:
        await self.db.run(delete(chat_messages).where(_m.id.in_(message_ids)))

    async def interrupted(self) -> list[ChatMessage]:
        rows = await self.db.all(select(chat_messages).where(_m.status == "writing"))
        return [ChatMessage.model_validate(dict(r)) for r in rows]

    async def question_before(self, answer: ChatMessage) -> ChatMessage | None:
        row = await self.db.one(
            select(chat_messages)
            .where(_m.chat_id == answer.chat_id, _m.role == "user", _m.created_at < answer.created_at)
            .order_by(_m.created_at.desc())
            .limit(1)
        )
        return ChatMessage.model_validate(dict(row)) if row else None

from papergraph import ChatCitation, ChatFigure, ChatMessage, ChatThread
from paprish_api.db import Pool, new_id

TITLE_CHARS = 80
_THREAD = """select c.*,
               exists(select 1 from chat_messages m where m.chat_id = c.id and m.status = 'writing') as writing
             from chats c"""


def title_from(question: str) -> str:
    line = " ".join(question.split())
    return line if len(line) <= TITLE_CHARS else line[: TITLE_CHARS - 3].rstrip() + "..."


class ChatStore:
    def __init__(self, pool: Pool) -> None:
        self.pool = pool

    async def threads(self, paper_id: str) -> list[ChatThread]:
        rows = await self.pool.fetch(f"{_THREAD} where c.paper_id = $1 order by c.updated_at desc", paper_id)
        return [ChatThread.model_validate(dict(r)) for r in rows]

    async def thread(self, paper_id: str, chat_id: str) -> ChatThread | None:
        row = await self.pool.fetchrow(f"{_THREAD} where c.paper_id = $1 and c.id = $2", paper_id, chat_id)
        return ChatThread.model_validate(dict(row)) if row else None

    async def start(self, paper_id: str, question: str) -> ChatThread:
        row = await self.pool.fetchrow(
            "insert into chats (id, paper_id, title) values ($1, $2, $3) returning *, false as writing",
            new_id(),
            paper_id,
            title_from(question),
        )
        assert row is not None
        return ChatThread.model_validate(dict(row))

    async def rename(self, chat_id: str, title: str) -> None:
        await self.pool.execute("update chats set title = $2 where id = $1", chat_id, title.strip())

    async def remove_if_empty(self, chat_id: str) -> None:
        await self.pool.execute(
            "delete from chats where id = $1 and not exists(select 1 from chat_messages where chat_id = $1)", chat_id
        )

    async def remove(self, chat_id: str) -> None:
        await self.pool.execute("delete from chats where id = $1", chat_id)

    async def messages(self, chat_id: str) -> list[ChatMessage]:
        rows = await self.pool.fetch("select * from chat_messages where chat_id = $1 order by created_at", chat_id)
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
        async with self.pool.acquire() as conn, conn.transaction():
            row = await conn.fetchrow(
                """insert into chat_messages (id, paper_id, chat_id, role, content, context, status, model)
                   values ($1, $2, $3, $4, $5, $6, $7, $8) returning *""",
                new_id(),
                paper_id,
                chat_id,
                role,
                content,
                context,
                status,
                model,
            )
            await conn.execute("update chats set updated_at = clock_timestamp() where id = $1", chat_id)
        assert row is not None
        return ChatMessage.model_validate(dict(row))

    async def write(self, message_id: str, content: str, thinking: str | None) -> None:
        """Saves an answer so far, so it survives the server stopping mid-answer."""
        await self.pool.execute(
            "update chat_messages set content = $2, thinking = $3 where id = $1", message_id, content, thinking
        )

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
        row = await self.pool.fetchrow(
            """update chat_messages set content = $2, citations = $3, figures = $4, model = $5, thinking = $6,
                 cards = $7, study = $8, status = 'done'
               where id = $1 returning *""",
            message_id,
            content,
            [c.model_dump() for c in citations],
            [f.model_dump() for f in figures],
            model,
            thinking,
            cards or [],
            study,
        )
        return ChatMessage.model_validate(dict(row)) if row else None

    async def rewind(self, chat_id: str, message_id: str) -> bool:
        """Deletes a message and everything said after it; false if it is not in this conversation."""
        at = await self.pool.fetchval(
            "select created_at from chat_messages where id = $1 and chat_id = $2", message_id, chat_id
        )
        if at is None:
            return False
        await self.pool.execute("delete from chat_messages where chat_id = $1 and created_at >= $2", chat_id, at)
        return True

    async def delete(self, *message_ids: str) -> None:
        await self.pool.execute("delete from chat_messages where id = any($1::text[])", list(message_ids))

    async def interrupted(self) -> list[ChatMessage]:
        rows = await self.pool.fetch("select * from chat_messages where status = 'writing'")
        return [ChatMessage.model_validate(dict(r)) for r in rows]

    async def question_before(self, answer: ChatMessage) -> ChatMessage | None:
        row = await self.pool.fetchrow(
            """select * from chat_messages where chat_id = $1 and role = 'user' and created_at < $2
               order by created_at desc limit 1""",
            answer.chat_id,
            answer.created_at,
        )
        return ChatMessage.model_validate(dict(row)) if row else None

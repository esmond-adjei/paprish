from papergraph import ChatCitation, ChatMessage
from paprish_api.db import Pool, new_id


class ChatStore:
    def __init__(self, pool: Pool) -> None:
        self.pool = pool

    async def messages(self, paper_id: str) -> list[ChatMessage]:
        rows = await self.pool.fetch("select * from chat_messages where paper_id = $1 order by created_at", paper_id)
        return [ChatMessage.model_validate(dict(r)) for r in rows]

    async def add(
        self,
        paper_id: str,
        role: str,
        content: str,
        *,
        context: str | None = None,
        citations: list[ChatCitation] | None = None,
        model: str | None = None,
        thinking: str | None = None,
    ) -> ChatMessage:
        row = await self.pool.fetchrow(
            """insert into chat_messages (id, paper_id, role, content, context, citations, model, thinking)
               values ($1, $2, $3, $4, $5, $6, $7, $8) returning *""",
            new_id(),
            paper_id,
            role,
            content,
            context,
            [c.model_dump() for c in citations or []],
            model,
            thinking,
        )
        assert row is not None
        return ChatMessage.model_validate(dict(row))

    async def delete(self, paper_id: str, message_id: str) -> None:
        await self.pool.execute("delete from chat_messages where id = $1 and paper_id = $2", message_id, paper_id)

    async def clear(self, paper_id: str) -> None:
        await self.pool.execute("delete from chat_messages where paper_id = $1", paper_id)

from datetime import date

import asyncpg

from papergraph import Card, CardBody, CardMemory, CardPaper, Judgement, Sureness
from paprish_api.db import Pool, new_id

SURENESS: tuple[Sureness, ...] = ("guess", "think", "certain")
# Less reading than this and a question about the paper would be a guess.
READ_SECONDS = 180

_CARDS = """
  select c.id, c.paper_id, c.made_by, c.body, c.archived, p.title,
         a.box, a.due, a.day as last, a.sure, a.correct
  from cards c
  join papers p on p.id = c.paper_id
  left join lateral (select * from card_answers where card_id = c.id order by id desc limit 1) a on true
  where not c.removed and p.deleted_at is null
"""


def _card(r: asyncpg.Record) -> Card:
    seen = r["box"] is not None
    return Card(
        **r["body"],
        id=r["id"],
        paper=CardPaper(id=r["paper_id"], title=r["title"]),
        by=r["made_by"],
        archived=r["archived"],
        memory=CardMemory(box=r["box"], due=r["due"], last=r["last"], sure=r["sure"], correct=r["correct"])
        if seen
        else None,
    )


class CardStore:
    def __init__(self, pool: Pool) -> None:
        self.pool = pool

    async def for_paper(self, paper_id: str) -> list[Card]:
        rows = await self.pool.fetch(f"{_CARDS} and c.paper_id = $1 order by c.created_at, c.id", paper_id)
        return [_card(r) for r in rows]

    async def by_model(self, paper_id: str) -> list[CardBody]:
        """Every card a model wrote, deleted ones too, so that none is written twice."""
        rows = await self.pool.fetch(
            "select body from cards where paper_id = $1 and made_by = 'model' order by created_at, id", paper_id
        )
        return [CardBody(**r["body"]) for r in rows]

    async def get(self, card_id: str) -> Card | None:
        row = await self.pool.fetchrow(f"{_CARDS} and c.id = $1", card_id)
        return _card(row) if row else None

    async def studied(self) -> list[Card]:
        """Cards of every paper the reader has spent time in, or answered or made cards for."""
        rows = await self.pool.fetch(
            f"""{_CARDS} and not c.archived and (
                  c.paper_id in (select paper_id from reading_time group by paper_id having sum(seconds) >= $1)
                  or exists (select from cards x join card_answers y on y.card_id = x.id where x.paper_id = c.paper_id)
                  or exists (select from cards x where x.paper_id = c.paper_id and x.made_by <> 'map')
                ) order by p.updated_at desc, c.created_at, c.id""",
            READ_SECONDS,
        )
        return [_card(r) for r in rows]

    async def read_lately(self, limit: int) -> list[str]:
        """Papers with time spent in them, latest first."""
        rows = await self.pool.fetch(
            """select r.paper_id from reading_time r join papers p on p.id = r.paper_id
               where p.deleted_at is null group by r.paper_id having sum(r.seconds) >= $1
               order by max(r.day) desc limit $2""",
            READ_SECONDS,
            limit,
        )
        return [r["paper_id"] for r in rows]

    async def made_from(self, paper_id: str) -> str | None:
        found: str | None = await self.pool.fetchval("select made_from from card_decks where paper_id = $1", paper_id)
        return found

    async def written(self, paper_id: str) -> bool:
        return bool(await self.pool.fetchval("select written from card_decks where paper_id = $1", paper_id))

    async def set_free(self, paper_id: str, made_from: str, cards: dict[str, CardBody]) -> None:
        """Replaces the cards made from the map and terms; a card that stays keeps what is known of it."""
        async with self.pool.acquire() as conn, conn.transaction():
            await conn.execute(
                """insert into card_decks (paper_id, made_from) values ($1, $2)
                   on conflict (paper_id) do update set made_from = excluded.made_from""",
                paper_id,
                made_from,
            )
            await conn.execute(
                """delete from cards where paper_id = $1 and made_by = 'map'
                   and not (removed or archived or edited) and id <> all($2)""",
                paper_id,
                list(cards),
            )
            for cid, body in cards.items():
                await conn.execute(
                    """insert into cards (id, paper_id, made_by, body) values ($1, $2, 'map', $3)
                       on conflict (id) do update set body = excluded.body where not cards.edited""",
                    cid,
                    paper_id,
                    body.model_dump(mode="json"),
                )

    async def add_written(self, paper_id: str, cards: list[CardBody]) -> None:
        async with self.pool.acquire() as conn, conn.transaction():
            for body in cards:
                await self._insert(conn, paper_id, "model", body)
            await conn.execute(
                """insert into card_decks (paper_id, written) values ($1, true)
                   on conflict (paper_id) do update set written = true""",
                paper_id,
            )

    async def add_asked(self, paper_id: str, cards: list[CardBody]) -> list[str]:
        """Cards the reader asked the chat for; the paper still counts as having none written from all of it."""
        async with self.pool.acquire() as conn, conn.transaction():
            return [await self._insert(conn, paper_id, "model", body) for body in cards]

    async def add_own(self, paper_id: str, body: CardBody) -> str:
        async with self.pool.acquire() as conn:
            return await self._insert(conn, paper_id, "reader", body)

    async def _insert(
        self, conn: asyncpg.pool.PoolConnectionProxy[asyncpg.Record], paper_id: str, by: str, body: CardBody
    ) -> str:
        card_id = new_id()
        await conn.execute(
            "insert into cards (id, paper_id, made_by, body) values ($1, $2, $3, $4)",
            card_id,
            paper_id,
            by,
            body.model_dump(mode="json"),
        )
        return card_id

    async def remove(self, card_id: str) -> bool:
        done: str = await self.pool.execute("update cards set removed = true where id = $1 and not removed", card_id)
        return done == "UPDATE 1"

    async def restore(self, card_id: str) -> None:
        await self.pool.execute("update cards set removed = false where id = $1", card_id)

    async def edit(self, card_id: str, body: CardBody) -> None:
        await self.pool.execute(
            "update cards set body = $2, edited = true where id = $1", card_id, body.model_dump(mode="json")
        )

    async def archive(self, card_id: str, archived: bool) -> None:
        await self.pool.execute("update cards set archived = $2 where id = $1", card_id, archived)

    async def answer(
        self, card_id: str, day: date, sure: Sureness, correct: bool, daily: bool, box: int, due: date
    ) -> None:
        await self.pool.execute(
            """insert into card_answers (card_id, day, sure, correct, daily, box, due)
               values ($1, $2, $3, $4, $5, $6, $7)""",
            card_id,
            day,
            sure,
            correct,
            daily,
            box,
            due,
        )

    async def daily_done(self, day: date) -> set[str]:
        rows = await self.pool.fetch("select distinct card_id from card_answers where daily and day = $1", day)
        return {r["card_id"] for r in rows}

    async def judgement(self) -> list[Judgement]:
        rows = await self.pool.fetch(
            "select sure, count(*)::int as asked, (count(*) filter (where correct))::int as right"
            " from card_answers group by sure"
        )
        found = {r["sure"]: r for r in rows}
        return [
            Judgement(
                sure=s, asked=found[s]["asked"] if s in found else 0, right=found[s]["right"] if s in found else 0
            )
            for s in SURENESS
        ]

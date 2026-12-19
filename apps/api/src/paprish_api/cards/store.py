from datetime import date

from sqlalchemy import RowMapping, exists, func, insert, or_, select, update
from sqlalchemy.ext.asyncio import AsyncConnection

from papergraph import Card, CardBody, CardMemory, CardPaper, Judgement, Sureness
from paprish_api.db import Database, new_id
from paprish_api.tables import card_answers, card_decks, cards, papers, reading_time

SURENESS: tuple[Sureness, ...] = ("guess", "think", "certain")
# Less reading than this and a question about the paper would be a guess.
READ_SECONDS = 180

_c = cards.c
_a = card_answers.c
_latest = (
    select(_a.id).where(_a.card_id == _c.id).order_by(_a.created_at.desc(), _a.id.desc()).limit(1).correlate(cards)
)
_CARDS = (
    select(_c.id, _c.paper_id, _c.made_by, _c.body, _c.archived, papers.c.title)
    .add_columns(_a.box, _a.due, _a.day.label("last"), _a.sure, _a.correct)
    .select_from(
        cards.join(papers, papers.c.id == _c.paper_id).outerjoin(card_answers, _a.id == _latest.scalar_subquery())
    )
    .where(~_c.removed, papers.c.deleted_at.is_(None))
)


def _card(r: RowMapping) -> Card:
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
    def __init__(self, db: Database) -> None:
        self.db = db

    async def for_paper(self, paper_id: str) -> list[Card]:
        rows = await self.db.all(_CARDS.where(_c.paper_id == paper_id).order_by(_c.created_at, _c.id))
        return [_card(r) for r in rows]

    async def by_model(self, paper_id: str) -> list[CardBody]:
        """Every card a model wrote, deleted ones too, so that none is written twice."""
        rows = await self.db.all(
            select(_c.body).where(_c.paper_id == paper_id, _c.made_by == "model").order_by(_c.created_at, _c.id)
        )
        return [CardBody(**r["body"]) for r in rows]

    async def get(self, card_id: str) -> Card | None:
        row = await self.db.one(_CARDS.where(_c.id == card_id))
        return _card(row) if row else None

    async def studied(self) -> list[Card]:
        """Cards of every paper the reader has spent time in, or answered or made cards for."""
        r = reading_time.c
        x, y = cards.alias("x"), card_answers.alias("y")
        read = select(r.paper_id).group_by(r.paper_id).having(func.sum(r.seconds) >= READ_SECONDS)
        answered = exists().select_from(x.join(y, y.c.card_id == x.c.id)).where(x.c.paper_id == _c.paper_id)
        made = exists().where(x.c.paper_id == _c.paper_id, x.c.made_by != "map")
        rows = await self.db.all(
            _CARDS.where(~_c.archived, or_(_c.paper_id.in_(read), answered, made)).order_by(
                papers.c.updated_at.desc(), _c.created_at, _c.id
            )
        )
        return [_card(r) for r in rows]

    async def read_lately(self, limit: int) -> list[str]:
        """Papers with time spent in them, latest first."""
        r = reading_time.c
        rows = await self.db.all(
            select(r.paper_id)
            .join(papers, papers.c.id == r.paper_id)
            .where(papers.c.deleted_at.is_(None))
            .group_by(r.paper_id)
            .having(func.sum(r.seconds) >= READ_SECONDS)
            .order_by(func.max(r.day).desc())
            .limit(limit)
        )
        return [row["paper_id"] for row in rows]

    async def made_from(self, paper_id: str) -> str | None:
        found: str | None = await self.db.value(select(card_decks.c.made_from).where(card_decks.c.paper_id == paper_id))
        return found

    async def written(self, paper_id: str) -> bool:
        return bool(await self.db.value(select(card_decks.c.written).where(card_decks.c.paper_id == paper_id)))

    async def set_free(self, paper_id: str, made_from: str, free: dict[str, CardBody]) -> None:
        """Replaces the cards made from the map and terms; a card that stays keeps what is known of it."""
        async with self.db.begin() as conn:
            deck = self.db.insert(card_decks).values(paper_id=paper_id, made_from=made_from)
            await conn.execute(
                deck.on_conflict_do_update(index_elements=["paper_id"], set_={"made_from": deck.excluded.made_from})
            )
            await conn.execute(
                cards.delete().where(
                    _c.paper_id == paper_id,
                    _c.made_by == "map",
                    ~(_c.removed | _c.archived | _c.edited),
                    _c.id.not_in(list(free)),
                )
            )
            for cid, body in free.items():
                add = self.db.insert(cards).values(
                    id=cid, paper_id=paper_id, made_by="map", body=body.model_dump(mode="json")
                )
                await conn.execute(
                    add.on_conflict_do_update(index_elements=["id"], set_={"body": add.excluded.body}, where=~_c.edited)
                )

    async def add_written(self, paper_id: str, bodies: list[CardBody]) -> None:
        async with self.db.begin() as conn:
            for body in bodies:
                await self._insert(conn, paper_id, "model", body)
            deck = self.db.insert(card_decks).values(paper_id=paper_id, written=True)
            await conn.execute(deck.on_conflict_do_update(index_elements=["paper_id"], set_={"written": True}))

    async def add_asked(self, paper_id: str, bodies: list[CardBody]) -> list[str]:
        """Cards the reader asked the chat for; the paper still counts as having none written from all of it."""
        async with self.db.begin() as conn:
            return [await self._insert(conn, paper_id, "model", body) for body in bodies]

    async def add_own(self, paper_id: str, body: CardBody) -> str:
        async with self.db.begin() as conn:
            return await self._insert(conn, paper_id, "reader", body)

    async def _insert(self, conn: AsyncConnection, paper_id: str, by: str, body: CardBody) -> str:
        card_id = new_id()
        await conn.execute(
            insert(cards).values(id=card_id, paper_id=paper_id, made_by=by, body=body.model_dump(mode="json"))
        )
        return card_id

    async def remove(self, card_id: str) -> bool:
        return await self.db.run(update(cards).where(_c.id == card_id, ~_c.removed).values(removed=True)) == 1

    async def restore(self, card_id: str) -> None:
        await self.db.run(update(cards).where(_c.id == card_id).values(removed=False))

    async def edit(self, card_id: str, body: CardBody) -> None:
        await self.db.run(update(cards).where(_c.id == card_id).values(body=body.model_dump(mode="json"), edited=True))

    async def archive(self, card_id: str, archived: bool) -> None:
        await self.db.run(update(cards).where(_c.id == card_id).values(archived=archived))

    async def answer(
        self, card_id: str, day: date, sure: Sureness, correct: bool, daily: bool, box: int, due: date
    ) -> None:
        await self.db.run(
            insert(card_answers).values(
                id=new_id(), card_id=card_id, day=day, sure=sure, correct=correct, daily=daily, box=box, due=due
            )
        )

    async def daily_done(self, day: date) -> set[str]:
        rows = await self.db.all(select(_a.card_id).distinct().where(_a.daily, _a.day == day))
        return {r["card_id"] for r in rows}

    async def judgement(self) -> list[Judgement]:
        rows = await self.db.all(
            select(_a.sure, func.count().label("asked"), func.count().filter(_a.correct).label("right")).group_by(
                _a.sure
            )
        )
        found = {r["sure"]: r for r in rows}
        return [
            Judgement(
                sure=s, asked=found[s]["asked"] if s in found else 0, right=found[s]["right"] if s in found else 0
            )
            for s in SURENESS
        ]

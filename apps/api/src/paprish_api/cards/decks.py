"""Puts each paper's deck together: free cards kept in step with its map, written ones added when asked for."""

import asyncio
import hashlib
from collections.abc import Callable
from datetime import date
from pathlib import Path

from papergraph import Card, CardBody, CardPaper, DailyCards, Deck, DocModel, PaperGraph
from paprish_api.cards import schedule
from paprish_api.stores import Stores
from paprish_llm import ModelSelector, Stage
from paprish_pipeline.cards import link_cards, pictures, term_cards, write_cards
from paprish_pipeline.rules.nli import MODEL_FOLDER
from paprish_pipeline.rules.nli import load as load_entailment
from paprish_pipeline.rules.text import content
from paprish_pipeline.rules.verify import Entail

# Bumped when free cards are made differently, so every paper's are made again.
FREE_VERSION = 2
DAILY_PAPERS = 12
RIVAL_OVERLAP = 0.6


def _free_id(paper_id: str, body: CardBody) -> str:
    about = f"{body.link.source.id}|{body.link.relation}|{body.link.target.id}" if body.link else body.answer.casefold()
    return hashlib.sha256(f"{paper_id}|{body.kind}|{about}".encode()).hexdigest()[:12]


class Decks:
    def __init__(
        self, stores: Stores, selector: Callable[[], ModelSelector], gate: asyncio.Semaphore, models_dir: Path | None
    ) -> None:
        self.stores = stores
        self.selector = selector
        self.gate = gate
        self.models_dir = models_dir
        self._writing: dict[str, asyncio.Task[None]] = {}

    async def deck(self, paper_id: str, day: date) -> Deck:
        await self._freshen(paper_id)
        cards = await self._illustrated(await self.stores.cards.for_paper(paper_id))
        live = [c for c in cards if not c.archived]
        return Deck(
            cards=schedule.in_order([c for c in live if c.kind != "versus"], day),
            written=await self.stores.cards.written(paper_id),
            daily=[c for c in live if c.kind == "versus"],
            archived=[c for c in cards if c.archived],
        )

    async def card(self, card_id: str) -> Card | None:
        card = await self.stores.cards.get(card_id)
        return (await self._illustrated([card]))[0] if card else None

    async def _illustrated(self, cards: list[Card]) -> list[Card]:
        """Adds the figures each card names, looked up now so that older cards have them too."""
        docs = {pid: await self.stores.papers.document(pid) for pid in {c.paper.id for c in cards}}
        return [c.model_copy(update={"pictures": pictures(c, doc)}) if (doc := docs[c.paper.id]) else c for c in cards]

    async def _freshen(self, paper_id: str) -> None:
        """Makes the free cards again when the map or the terms have changed."""
        glossary = await self.stores.papers.glossary(paper_id)
        paper = await self.stores.papers.require(paper_id)
        terms = hashlib.sha256(glossary.model_dump_json().encode()).hexdigest()[:8] if glossary else ""
        source = f"{FREE_VERSION}:{paper.graph_version}:{terms}"
        if await self.stores.cards.made_from(paper_id) == source:
            return
        raw = await self.stores.maps.get(paper_id, paper.graph_version) if paper.graph_version else None
        cards = [
            *(link_cards(PaperGraph.model_validate(raw), await self.stores.papers.document(paper_id)) if raw else []),
            *(term_cards(glossary) if glossary else []),
        ]
        await self.stores.cards.set_free(paper_id, source, {_free_id(paper_id, c): c for c in cards})

    async def write(self, paper_id: str) -> None:
        """Has the model write more questions. Asking twice waits for the same run."""
        task = self._writing.get(paper_id)
        if task is None:
            task = asyncio.create_task(self._write(paper_id))
            self._writing[paper_id] = task
            task.add_done_callback(lambda _: self._writing.pop(paper_id, None))
        await asyncio.shield(task)

    async def _write(self, paper_id: str) -> None:
        doc = await self.stores.papers.document(paper_id)
        if doc is None:
            raise KeyError(paper_id)
        known = await self.stores.cards.by_model(paper_id)
        async with self.gate:
            cards = await write_cards(doc, self.selector(), known, await self._entailment())
        if not cards and not known:
            raise ValueError("None of the questions held up against the paper")
        await self.stores.cards.add_written(paper_id, cards)

    async def _entailment(self) -> Entail | None:
        return await asyncio.to_thread(load_entailment, self.models_dir / MODEL_FOLDER) if self.models_dir else None

    async def write_asked(self, paper_id: str, doc: DocModel, about: str, count: int) -> list[str]:
        """Writes what the reader asked for in the chat; the ids of the cards that held up, maybe none."""
        known = await self.stores.cards.by_model(paper_id)
        async with self.gate:
            cards = await write_cards(doc, self.selector(), known, await self._entailment(), (about, count), Stage.CHAT)
        return await self.stores.cards.add_asked(paper_id, cards)

    async def daily(self, day: date) -> DailyCards:
        for paper_id in await self.stores.cards.read_lately(DAILY_PAPERS):
            await self._freshen(paper_id)
        done = await self.stores.cards.daily_done(day)
        pool = [c for c in await self.stores.cards.studied() if c.id not in done]
        papers = {c.paper.id: c.paper for c in pool}
        want = max(0, schedule.DAILY - len(done))
        dealt: dict[str, Card | None] = {}
        while True:
            picked = schedule.daily([c for c in pool if dealt.get(c.id, c)], day, want)
            fresh = [c for c in picked if c.id not in dealt]
            if not fresh:
                left = [c for c in (dealt[p.id] for p in picked) if c]
                return DailyCards(done=len(done), cards=await self._illustrated(left))
            for c in fresh:
                dealt[c.id] = await self._with_rival(c, papers)

    async def _with_rival(self, card: Card, papers: dict[str, CardPaper]) -> Card | None:
        """Gives a versus card another paper to tell this one from, one that the statement does not fit."""
        if card.kind != "versus":
            return card
        said = set(content(card.prompt))
        others = sorted(
            (p for p in papers.values() if p.id != card.paper.id),
            key=lambda p: hashlib.sha256(f"{card.id}|{p.id}".encode()).digest(),
        )
        for other in others[:4]:
            doc = await self.stores.papers.document(other.id)
            if doc is None or not said:
                continue
            closest = max((len(said & set(content(s.text))) for s in doc.sentences), default=0)
            if closest / len(said) < RIVAL_OVERLAP:
                pair = sorted([card.paper, other], key=lambda p: p.id)
                return card.model_copy(
                    update={"rivals": pair, "choices": [p.title for p in pair], "answer": card.paper.title}
                )
        return None

    async def shutdown(self) -> None:
        tasks = list(self._writing.values())
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

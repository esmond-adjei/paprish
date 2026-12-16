"""Cards: questions about what a paper says, and what the reader remembers of it."""

from datetime import date

from fastapi import APIRouter, HTTPException, status
from fastapi.responses import FileResponse

from papergraph import Card, CardAnswer, CardBody, CardEdit, CardIn, DailyCards, Deck, Defence, DefenceIn, Judgement
from paprish_api.cards import schedule
from paprish_api.cards.edit import edited
from paprish_api.deps import Db, Existing, Lib
from paprish_api.papers.library import Library
from paprish_api.papers.previews import drawn, pdf_or_404
from paprish_llm import LLMError
from paprish_pipeline.cards import judge
from paprish_pipeline.cards.figures import picture_box

router = APIRouter(tags=["cards"])

FIGURE_WIDTH = 1200


async def _card(library: Library, card_id: str) -> Card:
    card = await library.decks.card(card_id)
    if card is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such card")
    return card


@router.get("/cards/daily")
async def daily(library: Lib, today: date) -> DailyCards:
    return await library.decks.daily(today)


@router.get("/cards/judgement")
async def judgement(db: Db) -> list[Judgement]:
    return await db.cards.judgement()


@router.get("/papers/{paper_id}/cards")
async def get_deck(library: Lib, paper: Existing, today: date) -> Deck:
    return await library.decks.deck(paper.id, today)


@router.post("/papers/{paper_id}/cards/write")
async def write(library: Lib, paper: Existing, today: date) -> Deck:
    if not paper.has_document:
        raise HTTPException(status.HTTP_409_CONFLICT, "This paper isn't ready yet. Try again in a moment.")
    try:
        await library.decks.write(paper.id)
    except LLMError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"The model couldn't set questions: {exc}") from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"{exc}. Try again.") from exc
    return await library.decks.deck(paper.id, today)


@router.post("/papers/{paper_id}/cards", status_code=status.HTTP_201_CREATED)
async def add_card(library: Lib, db: Db, paper: Existing, body: CardIn) -> Card:
    if body.picture and not body.picture.startswith(f"/papers/{paper.id}/notebook/pictures/"):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "That picture isn't from this paper")
    if not body.answer.strip() and not body.picture:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "A card needs an answer")
    made = CardBody(kind="own", prompt=body.prompt, answer=body.answer, spans=body.spans, picture=body.picture)
    return await _card(library, await db.cards.add_own(paper.id, made))


@router.patch("/cards/{card_id}")
async def edit_card(library: Lib, db: Db, card_id: str, body: CardEdit) -> Card:
    card = await _card(library, card_id)
    if body.model_fields_set - {"archived"}:
        try:
            new = edited(CardBody.model_validate(card.model_dump(include=set(CardBody.model_fields))), body)
        except ValueError as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
        await db.cards.edit(card_id, new)
    if body.archived is not None:
        await db.cards.archive(card_id, body.archived)
    return await _card(library, card_id)


@router.post("/cards/{card_id}/restore")
async def restore(library: Lib, db: Db, card_id: str) -> Card:
    """Brings back a deleted card, as it was."""
    await db.cards.restore(card_id)
    return await _card(library, card_id)


@router.delete("/cards/{card_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove(db: Db, card_id: str) -> None:
    if not await db.cards.remove(card_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such card")


@router.post("/cards/{card_id}/answers")
async def answer(library: Lib, db: Db, card_id: str, body: CardAnswer) -> Card:
    card = await _card(library, card_id)
    box, due = schedule.after(card.memory.box if card.memory else None, body.sure, body.correct, body.day)
    await db.cards.answer(card_id, body.day, body.sure, body.correct, body.daily, box, due)
    return await _card(library, card_id)


@router.post("/cards/{card_id}/defence")
async def defend(library: Lib, card_id: str, body: DefenceIn) -> Defence:
    card = await _card(library, card_id)
    if card.kind != "defend":
        raise HTTPException(status.HTTP_409_CONFLICT, "This card has nothing to defend")
    try:
        return await judge(card, body.text, library.selector)
    except LLMError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"The reviewer couldn't answer: {exc}") from exc


@router.get("/papers/{paper_id}/figures/{figure_id}", response_class=FileResponse)
async def get_figure(db: Db, paper: Existing, figure_id: str) -> FileResponse:
    """A figure cut from its page, without its caption where the two can be told apart."""
    doc = await db.papers.document(paper.id)
    figure = next((f for f in doc.figures if f.id == figure_id), None) if doc else None
    box = picture_box(figure, doc) if doc and figure else None
    if figure is None or box is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such figure")
    pdf = pdf_or_404(db, paper)
    return await drawn(pdf, pdf.parent / "figures" / f"{figure.id}.png", figure.page - 1, FIGURE_WIDTH, box)

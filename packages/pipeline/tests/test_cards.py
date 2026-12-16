import json
from pathlib import Path
from typing import Any

import pytest

from papergraph import BBox, CardBody, CardFigure, FigureInfo, Glossary, PaperGraph, SourceSpan, Term
from paprish_pipeline.cards import judge, link_cards, term_cards, write_cards
from paprish_pipeline.cards.defend import verdict
from paprish_pipeline.cards.figures import drawing_box, picture_box, pictures
from paprish_pipeline.chat import cards_wanted, shown_until, studied
from paprish_pipeline.testing import FakeSelector, small_doc, text_doc

GRAPH = PaperGraph.model_validate(
    json.loads((Path(__file__).parents[3] / "fixtures" / "sample-papergraph.v2.json").read_text())
)
DOC = text_doc(
    [
        (
            "1 Results",
            [
                "Our sorting method handles 40 million items in 2.5 seconds [3, 4].",
                "The older baseline needs 9 seconds for the very same items.",
                "Sorting this way always doubles the memory that the baseline uses.",
                "Short text.",
            ],
        )
    ]
)


async def written(found: dict[str, Any], known: list[CardBody] | None = None, **kw: Any) -> list[CardBody]:
    return await write_cards(DOC, FakeSelector({"CardsOut": found}), known or [], **kw)


def test_link_cards_hide_one_end_and_offer_only_wrong_others() -> None:
    cards = link_cards(GRAPH)
    assert cards
    labels = {n.label: n for n in GRAPH.nodes}
    joined = {(e.type, e.source, e.target) for e in GRAPH.edges}
    for c in cards:
        assert c.link
        hidden, shown = (c.link.target, c.link.source) if c.link.blank == "target" else (c.link.source, c.link.target)
        assert c.answer == hidden.label
        assert c.answer in c.choices
        assert shown.label not in c.choices
        for wrong in set(c.choices) - {c.answer}:
            n = labels[wrong]
            assert n.type == hidden.type
            pair = (shown.id, n.id) if c.link.blank == "target" else (n.id, shown.id)
            assert (c.link.relation, *pair) not in joined
    assert link_cards(GRAPH) == cards


def test_term_cards_leave_out_meanings_that_give_the_term_away() -> None:
    def term(name: str, meaning: str) -> Term:
        return Term(term=name, forms=[name.lower()], meaning=meaning)

    cards = term_cards(
        Glossary(
            terms=[
                term("Pivot", "The item that every other item is compared with first."),
                term("Heap", "A tree where a heap keeps its largest item on top."),
                term("Run", "Too short."),
                term("Merge", "This step joins two lists that are sorted already."),
            ]
        )
    )
    assert [(c.answer, c.accept) for c in cards] == [("Pivot", ["Pivot", "pivot"])]


@pytest.mark.parametrize(
    ("hidden", "kept"),
    [
        ("2.5 seconds", True),
        ("3 seconds", False),
        ("in", False),
        ("sorting method handles 40 million items", False),
    ],
)
async def test_ink_covers_only_words_the_sentence_has(hidden: str, kept: bool) -> None:
    cards = await written({"redacted": [{"sentence_id": "[s0001]", "hidden": hidden}]})
    assert bool(cards) is kept
    if kept:
        # The citation marker is left out of what the reader sees.
        assert cards[0].passage == "Our sorting method handles 40 million items in 2.5 seconds."
        assert cards[0].spans[0].sentence_ids == ["s0001"]


async def test_results_must_be_in_the_cited_text() -> None:
    base = {"sentence_id": "s0001", "question": "How long does it take?", "wrong": ["An hour", "A day", "A week"]}
    good = base | {"right": "It handles 40 million items in 2.5 seconds"}
    cards = await written(
        {
            "results": [
                good,
                base | {"right": "It takes 7 seconds to handle the items", "question": "Number not there?"},
                base | {"right": "Purple elephants", "question": "Nothing to do with it?"},
                good | {"question": "Only one other choice?", "wrong": ["An hour"]},
                good | {"sentence_id": "s0099", "question": "No such sentence?"},
            ]
        }
    )
    assert [c.prompt for c in cards] == ["How long does it take?"]
    assert len(cards[0].choices) == 4
    assert cards[0].answer in cards[0].choices


async def test_a_forgery_is_made_by_code_and_must_be_false() -> None:
    forge = {"sentence_id": "s0003", "find": "doubles", "replace": "halves", "true_sentence_ids": ["s0001", "s0002"]}
    found = {
        "forgeries": [
            forge,
            forge | {"find": "triples"},
            forge | {"true_sentence_ids": ["s0001", "s0004"]},
            forge | {"sentence_id": "s0002", "find": "9 seconds", "replace": "a while"},
        ]
    }
    [card] = await written(found)
    assert card.forgery
    assert card.choices[card.forgery.choice] == "Sorting this way always halves the memory that the baseline uses."
    assert (card.forgery.was, card.forgery.now) == ("doubles", "halves")
    assert await written(found, entail=lambda pairs: [(0.95, 0.0) for _ in pairs]) == []


async def test_challenges_keep_only_points_the_paper_makes() -> None:
    ask = {"sentence_ids": ["s0003"], "challenge": "What does the speed cost?"}
    cards = await written(
        {
            "challenges": [
                ask | {"points": ["It doubles the memory the baseline uses", "It runs on 12 machines"]},
                ask | {"challenge": "Other?", "points": ["It runs on 12 machines"]},
            ]
        }
    )
    assert [(c.prompt, c.points) for c in cards] == [
        ("What does the speed cost?", ["It doubles the memory the baseline uses"])
    ]


async def test_questions_already_asked_are_not_kept_again() -> None:
    found = {"redacted": [{"sentence_id": "s0001", "hidden": "2.5 seconds"}]}
    known = await written(found)
    assert await written(found, known) == []


def figure(*boxes: tuple[float, float]) -> FigureInfo:
    return FigureInfo(
        id="f", label="Figure 1", page=1, bboxes=[BBox(page=1, x0=50, x1=200, y0=a, y1=b) for a, b in boxes]
    )


@pytest.mark.parametrize(
    ("boxes", "cut"),
    [
        (((310, 320), (100, 300)), (96, 309)),
        (((500, 510), (100, 300)), (96, 304)),
        (((310, 320),), None),
    ],
)
def test_a_figure_is_cut_out_down_to_its_caption(boxes: Any, cut: tuple[float, float] | None) -> None:
    box = drawing_box(figure(*boxes), DOC)
    assert (box and (box.y0, box.y1)) == cut


def test_a_card_shows_the_figures_it_names_and_waits_with_those_its_source_names() -> None:
    def info(kind: Any, number: int, height: int = 100) -> FigureInfo:
        box = BBox(page=1, x0=0, y0=0, x1=100, y1=height)
        label = f"{kind.title()} {number}"
        return FigureInfo(id=f"{kind}{number}", label=label, kind=kind, page=1, bboxes=[box])

    doc = DOC.model_copy(
        update={"figures": [info("figure", 1), info("figure", 2), info("figure", 3, 10), info("table", 1)]}
    )

    def shown(kind: Any, prompt: str, quote: str = "x", **over: Any) -> list[tuple[str, bool]]:
        span = SourceSpan(quote=quote, page=1)
        card = CardBody(kind=kind, prompt=prompt, answer="a", spans=[span], **over)
        return [(p.figure.id, p.after) for p in pictures(card, doc)]

    assert shown("result", "What does Fig. 1a show?", "As in Figure 2.") == [("figure1", False), ("figure2", True)]
    assert shown("defend", "Is it faster?", "See figures 2 and 3.") == [("figure2", False)]
    assert shown("result", "What does Table 1 say?") == [("table1", True)]
    assert shown("result", "What next?", "Figure 3 and Figure 12 show it.") == []
    own = CardFigure(id="figure2", label="Figure 2", page=1)
    assert shown("figure", "What is this?", "Figure 2 shows it.", figure=own) == []


def test_a_figure_known_only_by_its_caption_is_the_space_over_it() -> None:
    def info(label: str, y: float) -> FigureInfo:
        return FigureInfo(id="f", label=label, page=1, bboxes=[BBox(page=1, x0=20, y0=y, x1=60, y1=y + 10)])

    lowest = 90
    line = DOC.sentences[0].model_copy(update={"bboxes": [BBox(page=1, x0=0, y0=80, x1=100, y1=lowest)]})
    doc = DOC.model_copy(update={"sentences": [line]})
    box = picture_box(info("Figure 1", lowest + 200), doc)
    assert box
    assert (box.y0, box.y1) == (lowest + 1, lowest + 199)
    assert picture_box(info("Figure 1", lowest + 20), doc) is None
    assert picture_box(info("Figure", lowest + 200), doc) is None


def test_a_cited_work_shows_its_title_authors_and_sentences() -> None:
    doc = small_doc()
    raw = GRAPH.model_dump(mode="json")
    work = next(n for n in raw["nodes"] if n.get("reference"))
    work |= {"label": "Estimation ofDependences", "importance": 1.0}
    work["reference"] |= {"authors_display": None, "authors": ["Corinna Cortes", "Vladimir Vapnik"], "year": 1995}
    edge = next(e for e in raw["edges"] if e["target"] == work["id"] and e["type"] != "contains")
    edge["rationale"] = "The idea it extends [s0002][s0001, s9999]."
    card = next(c for c in link_cards(PaperGraph.model_validate(raw), doc) if c.answer.startswith("Estimation"))
    assert card.answer == "Estimation of Dependences"
    assert card.bylines[card.answer] == "Cortes and Vapnik, 1995"
    assert [s.sentence_ids for s in card.cites] == [["s0002"], ["s0001"]]


@pytest.mark.parametrize(
    ("covered", "wrong", "expected"),
    [
        ([True, True], False, "strong"),
        ([True, True, False], False, "strong"),
        ([True, False], False, "fair"),
        ([False, False], False, "weak"),
        ([True, True], True, "fair"),
        ([True, False], True, "weak"),
    ],
)
def test_verdicts(covered: list[bool], wrong: bool, expected: str) -> None:
    assert verdict(covered, wrong) == expected


async def test_the_reviewer_ticks_the_points_made() -> None:
    card = CardBody(kind="defend", prompt="Why?", answer="", points=["Fast", "Small"])
    reply = {"points_made": [2, 7], "wrong": False, "reply": " Fair point. "}
    result = await judge(card, "It is small", FakeSelector({"DefenceOut": reply}))
    assert (result.covered, result.verdict, result.reply) == ([False, True], "fair", "Fair point.")


@pytest.mark.parametrize(
    ("answer", "wanted"),
    [
        ("[[cards 4: the memory cost [s0003]]]", ("the memory cost [s0003]", 4)),
        ("[[cards: what to ask about speed]]", ("speed", 3)),
        ("[[cards 50: speed", ("speed", 10)),
        ("[[cards 3: ]]", None),
        ("It sorts faster [s0001].", None),
    ],
)
def test_a_request_for_cards_is_read_from_the_chat(answer: str, wanted: tuple[str, int] | None) -> None:
    assert cards_wanted(answer) == wanted


@pytest.mark.parametrize(
    ("answer", "shown", "about"),
    [
        ("Fast [s0001].\n[[study: the speed]]", "Fast [s0001].", "the speed"),
        ("Fast [s0001].\n[[study: ]]", "Fast [s0001].", None),
        ("The matrix $[[1, 2]]$ is small.", "The matrix $[[1, 2]]$ is small.", None),
    ],
)
def test_what_is_worth_studying_is_taken_off_the_answer(answer: str, shown: str, about: str | None) -> None:
    assert studied(answer) == (shown, about)
    assert answer[: shown_until(answer)].rstrip() == shown
    for end in range(len(answer)):
        assert "[[s" not in answer[: shown_until(answer[:end])]

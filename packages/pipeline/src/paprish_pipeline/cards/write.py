"""Questions a model writes from a paper. Code drops any whose answer the cited sentences do not bear out."""

import re
from collections import Counter

from pydantic import BaseModel, Field

from papergraph import CardBody, CardFigure, CardForgery, DocModel, FigureInfo, Sentence, SourceSpan
from paprish_llm import ModelSelector, Stage, StructuredRequest
from paprish_pipeline.cards.figures import drawing_box
from paprish_pipeline.cards.free import shuffled
from paprish_pipeline.cards.wording import cited, uncited
from paprish_pipeline.extract.build import number_found, numbers_in
from paprish_pipeline.extract.render import render_document
from paprish_pipeline.prompts import prompt
from paprish_pipeline.rules.text import Idf, content
from paprish_pipeline.rules.verify import Entail, check, claimed_numbers, quoted_numbers

MIN_WORDS, MAX_WORDS = 8, 60
MAX_HIDDEN = 5
COVERED = 0.35
SAME_MEANING = 0.7


class Redact(BaseModel):
    sentence_id: str
    hidden: str = Field(description="1 to 5 words copied exactly from the sentence")


class Choose(BaseModel):
    sentence_id: str
    question: str
    right: str
    wrong: list[str]
    why: str = ""


class Forge(BaseModel):
    sentence_id: str
    find: str = Field(description="Words copied exactly from the sentence")
    replace: str
    true_sentence_ids: list[str]


class AboutFigure(Choose):
    figure_id: str


class Trait(BaseModel):
    sentence_id: str
    text: str


class Challenge(BaseModel):
    sentence_ids: list[str]
    challenge: str
    points: list[str]


class CardsOut(BaseModel):
    redacted: list[Redact] = []
    results: list[Choose] = []
    forgeries: list[Forge] = []
    figures: list[AboutFigure] = []
    traits: list[Trait] = []
    challenges: list[Challenge] = []


_MARKERS = re.compile(r"\s*\[\d[\d,\s\u2013-]*\]")
_BULLET = re.compile(r"^(?:[\u2022\u00b7*-]|\(?\d{1,2}\))\s+")


def plain(text: str) -> str:
    return " ".join(uncited(text).split())


def passage_of(s: Sentence) -> str:
    """The sentence as a reader should see it, without citation markers or a list's bullet."""
    return _BULLET.sub("", plain(_MARKERS.sub("", s.text)))


def span_of(s: Sentence) -> SourceSpan:
    return SourceSpan(quote=s.text, page=s.page, section=s.section, sentence_ids=[s.id], bboxes=s.bboxes)


def _askable_figures(doc: DocModel) -> list[FigureInfo]:
    """A table's caption cannot be told apart from the table, and it often gives the answer."""
    return [f for f in doc.figures if f.kind == "figure" and f.caption and drawing_box(f, doc)]


class _Checker:
    def __init__(self, doc: DocModel, entail: Entail | None) -> None:
        self.doc = doc
        self.order = [s.id for s in doc.sentences]
        self.by_id = {s.id: s for s in doc.sentences}
        self.figures = {f.id: f for f in _askable_figures(doc)}
        self.idf = Idf(s.text for s in doc.sentences)
        self.entail = entail

    def sentence(self, sid: str) -> Sentence | None:
        s = self.by_id.get(sid.strip().strip("[]"))
        return s if s and MIN_WORDS <= len(s.text.split()) <= MAX_WORDS else None

    def around(self, s: Sentence) -> str:
        i = self.order.index(s.id)
        return " ".join(self.by_id[x].text for x in self.order[max(0, i - 1) : i + 2])

    def borne_out(self, claim: str, text: str) -> bool:
        pool = quoted_numbers(text)
        if not all(number_found(n, pool) for n in claimed_numbers(claim, "")):
            return False
        if check(claim, "", text, self.idf).label_cover >= COVERED:
            return True
        return bool(self.entail and self.entail([(text, claim)])[0][0] >= SAME_MEANING)

    def redacted(self, r: Redact) -> CardBody | None:
        s, hidden = self.sentence(r.sentence_id), plain(r.hidden)
        if s is None or not hidden or len(hidden.split()) > MAX_HIDDEN:
            return None
        passage = passage_of(s)
        if len(re.findall(rf"(?<!\w){re.escape(hidden)}(?!\w)", passage)) != 1:
            return None
        if not content(hidden) and not numbers_in(hidden):
            return None
        return CardBody(
            kind="redacted",
            prompt="What is under the ink?",
            answer=hidden,
            accept=[hidden],
            passage=passage,
            spans=[span_of(s)],
        )

    def _options(self, c: Choose) -> list[str] | None:
        right = plain(c.right)
        options = list(dict.fromkeys([right, *(plain(w) for w in c.wrong)]))[:4]
        low = [o.casefold() for o in options]
        if not right or len(options) < 3 or len(set(low)) < len(low) or low[0] in c.question.casefold():
            return None
        return shuffled(options, c.question)

    def chosen(self, c: Choose) -> CardBody | None:
        s, options = self.sentence(c.sentence_id), self._options(c)
        if s is None or options is None or not self.borne_out(c.right, self.around(s)):
            return None
        return CardBody(
            kind="result",
            prompt=plain(c.question),
            answer=plain(c.right),
            choices=options,
            why=c.why.strip() or None,
            cites=cited(c.why, self.doc),
            spans=[span_of(s)],
        )

    def figure(self, c: AboutFigure) -> CardBody | None:
        f, options = self.figures.get(c.figure_id.strip()), self._options(c)
        s = self.by_id.get(c.sentence_id.strip().strip("[]"))
        if f is None or options is None:
            return None
        if not self.borne_out(c.right, f"{f.caption or ''} {self.around(s) if s else ''}"):
            return None
        return CardBody(
            kind="figure",
            prompt=plain(c.question),
            answer=plain(c.right),
            choices=options,
            why=c.why.strip() or None,
            cites=cited(c.why, self.doc),
            spans=[span_of(s)] if s else [],
            figure=CardFigure(id=f.id, label=f.label, page=f.page, caption=f.caption),
        )

    def forged(self, f: Forge) -> CardBody | None:
        s, was, now = self.sentence(f.sentence_id), plain(f.find), plain(f.replace)
        true = [t for t in (self.sentence(i) for i in dict.fromkeys(f.true_sentence_ids)) if t and t is not s][:2]
        if s is None or len(true) < 2 or not was or not now or was.casefold() == now.casefold():
            return None
        original = passage_of(s)
        if original.count(was) != 1 or len(was.split()) > 8 or len(now.split()) > 8:
            return None
        if bool(numbers_in(was)) != bool(numbers_in(now)):
            return None
        altered = original.replace(was, now)
        # A reworded sentence that is still true would be no forgery.
        if self.entail and self.entail([(original, altered)])[0][0] >= SAME_MEANING:
            return None
        choices = shuffled([altered, *(passage_of(t) for t in true)], original)
        return CardBody(
            kind="forgery",
            prompt="Which of these was altered?",
            answer=altered,
            choices=choices,
            spans=[span_of(s)],
            forgery=CardForgery(choice=choices.index(altered), was=was, now=now),
        )

    def trait(self, t: Trait) -> CardBody | None:
        s, text = self.sentence(t.sentence_id), plain(t.text).rstrip(".")
        if s is None or not text or len(text) > 160 or not self.borne_out(text, self.around(s)):
            return None
        return CardBody(kind="versus", prompt=text, answer="", spans=[span_of(s)])

    def challenge(self, c: Challenge) -> CardBody | None:
        cited = [s for s in (self.by_id.get(i.strip().strip("[]")) for i in dict.fromkeys(c.sentence_ids)) if s][:4]
        if not cited or not c.challenge.strip():
            return None
        text = " ".join(self.around(s) for s in cited)
        points = [plain(p) for p in c.points if p.strip() and self.borne_out(p, text)][:3]
        if not points:
            return None
        return CardBody(
            kind="defend",
            prompt=plain(c.challenge),
            answer=" ".join(points),
            points=points,
            spans=[span_of(s) for s in cited],
        )


def clean_cards(found: CardsOut, doc: DocModel, entail: Entail | None, known: set[str]) -> list[CardBody]:
    c = _Checker(doc, entail)
    made = [
        *map(c.redacted, found.redacted),
        *map(c.chosen, found.results),
        *map(c.figure, found.figures),
        *map(c.forged, found.forgeries),
        *map(c.trait, found.traits),
        *map(c.challenge, found.challenges),
    ]
    out = []
    seen = set(known)
    for card in made:
        if card and (key := key_of(card)) not in seen:
            seen.add(key)
            out.append(card)
    return out


def key_of(card: CardBody) -> str:
    """What makes two cards the same question."""
    asked = card.passage or (card.forgery and card.answer) or card.prompt
    return f"{card.kind}|{asked}".casefold()


# Asked for on top, as some do not hold up.
SPARE = 2


def _spread(cards: list[CardBody], count: int) -> list[CardBody]:
    """The first of each kind, then the second of each, so a few cards are not all of one kind."""
    seen: Counter[str] = Counter()
    turns = []
    for c in cards:
        turns.append((seen[c.kind], c))
        seen[c.kind] += 1
    return [c for _, c in sorted(turns, key=lambda t: t[0])][:count]


async def write_cards(
    doc: DocModel,
    selector: ModelSelector,
    known: list[CardBody],
    entail: Entail | None = None,
    asked: tuple[str, int] | None = None,
    stage: Stage = Stage.TERMS,
) -> list[CardBody]:
    """New questions, none of them among `known`; with `asked`, only about that and at most so many."""
    figures = [f"- {f.id}: {f.label}. {f.caption}" for f in _askable_figures(doc)]
    instructions = prompt("cards")
    if figures:
        instructions += "\n\nFigures you can ask about:\n" + "\n".join(figures)
    if known:
        old = "\n".join(f"- {c.passage or c.prompt}" for c in known)
        instructions += f"\n\nThese are already asked, so ask about other things:\n{old}"
    if asked:
        about, count = asked
        instructions += "\n\n" + prompt("cards_asked").format(about=about, count=count + SPARE)
    provider, spec = selector.for_stage(stage)
    result = await provider.structured(
        StructuredRequest(
            instructions=instructions, output=CardsOut, document=render_document(doc), system=prompt("cards_system")
        ),
        spec,
    )
    cards = clean_cards(result.output, doc, entail, {key_of(c) for c in known})
    if asked:
        return _spread([c for c in cards if c.kind != "versus"], asked[1])
    return cards

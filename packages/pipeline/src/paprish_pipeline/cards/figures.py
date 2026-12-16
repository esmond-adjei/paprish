"""Where a figure sits on its page, and which figures a card names."""

import re

from papergraph import BBox, CardBody, CardFigure, CardPicture, DocModel, FigureInfo

# The parser gives a caption as one box a line, and the figure itself as one tall box.
MIN_HEIGHT = 40
MARGIN = 4
# The parser often misses a figure's edge, so the cut reaches for the text around it when that is near.
REACH = 70
MOST_PICTURES = 2
_NAMED = re.compile(r"\b(fig|tab)(?:ures?|les?|s)?\b\.?\s*(\d+)", re.IGNORECASE)


# No figure is taller than this; a larger gap is one the parser read nothing in.
MAX_GAP = 520


def picture_box(figure: FigureInfo, doc: DocModel) -> BBox | None:
    """As `drawing_box`, or else the empty space over the caption, which may hold text the parser missed."""
    return drawing_box(figure, doc) or _above_caption(figure, doc)


def _above_caption(figure: FigureInfo, doc: DocModel) -> BBox | None:
    caption = [b for b in figure.bboxes if b.page == figure.page]
    if figure.kind != "figure" or not caption or not _named(figure.label):
        return None
    every = [b for s in doc.sentences for b in s.bboxes]
    every += [b for f in doc.figures if f is not figure for b in f.bboxes]
    every += [b for e in doc.bibliography for b in e.bboxes]
    texts = [b for b in every if b.page == figure.page]
    x0, x1 = min(b.x0 for b in caption), max(b.x1 for b in caption)
    column = [b for b in texts if b.x0 < x1 and b.x1 > x0]
    x0, x1 = min([x0, *(b.x0 for b in column)]), max([x1, *(b.x1 for b in column)])
    bottom = min(b.y0 for b in caption)
    above = [b.y1 for b in texts if b.x0 < x1 and b.x1 > x0 and b.y1 <= bottom + MARGIN]
    # With no text above, it starts where the text of the other pages does, under any running header.
    top = max(above) if above else min((b.y0 for b in every), default=bottom)
    if not MIN_HEIGHT < bottom - top < MAX_GAP:
        return None
    return BBox(page=figure.page, x0=max(0, x0 - MARGIN), x1=x1 + MARGIN, y0=top + 1, y1=bottom - 1)


def _named(text: str) -> list[tuple[str, str]]:
    return [(kind.lower(), number) for kind, number in _NAMED.findall(text)]


def pictures(card: CardBody, doc: DocModel) -> list[CardPicture]:
    """Figures the card names. Those only its source names, and tables, wait until it is answered."""
    asked = _named(f"{card.prompt} {card.passage or ''}")
    source = _named(" ".join([card.why or "", *(f"{s.quote} {s.section or ''}" for s in card.spans)]))
    if card.kind == "defend":
        asked += source
    found = []
    for name in dict.fromkeys([*asked, *source]):
        figure = next((f for f in doc.figures if name in _named(f.label) and picture_box(f, doc)), None)
        if figure is None or (card.figure and card.figure.id == figure.id):
            continue
        after = name not in asked or figure.kind == "table" or card.kind in ("versus", "link")
        shown = CardFigure(id=figure.id, label=figure.label, page=figure.page, caption=figure.caption)
        found.append(CardPicture(figure=shown, after=after))
    return found[:MOST_PICTURES]


def drawing_box(figure: FigureInfo, doc: DocModel) -> BBox | None:
    """The figure without its caption, as wide as both; None when the parser found only the caption."""
    here = [b for b in figure.bboxes if b.page == figure.page]
    tall = [b for b in here if b.y1 - b.y0 > MIN_HEIGHT]
    if not tall:
        return None
    x0, x1 = min(b.x0 for b in here), max(b.x1 for b in here)
    top, bottom = min(b.y0 for b in tall), max(b.y1 for b in tall)
    others = [b for s in doc.sentences for b in s.bboxes]
    others += [b for f in doc.figures if f is not figure for b in f.bboxes]
    around = [b for b in others if b.page == figure.page and b.x0 < x1 and b.x1 > x0]
    around += [b for b in here if b not in tall]
    above = max((b.y1 for b in around if b.y1 <= top + MARGIN), default=None)
    below = min((b.y0 for b in around if b.y0 >= bottom - MARGIN), default=None)
    top = above + 1 if above is not None and top - above < REACH else top - MARGIN
    bottom = below - 1 if below is not None and below - bottom < REACH else bottom + MARGIN
    return BBox(page=figure.page, x0=max(0, x0 - MARGIN), x1=x1 + MARGIN, y0=max(0, top), y1=bottom)

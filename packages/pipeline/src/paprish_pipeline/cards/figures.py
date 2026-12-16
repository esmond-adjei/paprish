"""Where a figure sits on its page."""

from papergraph import BBox, DocModel, FigureInfo

# The parser gives a caption as one box a line, and the figure itself as one tall box.
MIN_HEIGHT = 40
MARGIN = 4
# The parser often misses a figure's edge, so the cut reaches for the text around it when that is near.
REACH = 70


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

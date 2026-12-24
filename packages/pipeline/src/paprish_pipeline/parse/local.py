"""PDF bytes to a DocModel on this computer alone: a small model finds the regions, rules read them."""

# ruff: noqa: RUF001

import re
import statistics
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass, field

from papergraph import BBox, BibEntry, Citation, DocModel, FigureInfo, PageInfo, Section, Sentence
from paprish_pipeline.parse import references, sentences
from paprish_pipeline.parse.layout import Layout, Region, draw
from paprish_pipeline.parse.pdf import open_pdf
from paprish_pipeline.parse.text import Char, Hyphens, Run, Word, flow, join, lines, page_words

PROSE = {"text", "abstract", "content"}
GRAPHIC = {"image", "chart", "table", "algorithm"}
_CAPTION = re.compile(
    r"^(?:(?:Extended Data|Supplementary)\s+)?(Fig(?:ure|\.)?|Table|Tab\.|TABLE|FIGURE|FIG\.)\s*"
    r"([A-Z]?\.?\d+[a-z]?|[IVXL]+)\b"
)
_NUMBERED = re.compile(
    r"^(?:(?:Appendix|Section)\s+)?((?:\d{1,2}|[A-Z])(?:\.\d{1,2})+\.?|\d{1,2}\.?|[IVX]{1,5}\.|[A-Z]\.|[a-z]\)|\d{1,2}\))\s+(?=\S)"
)
_BIBLIOGRAPHY = re.compile(r"^(?:references|bibliography|literature cited|works cited|references and notes)\b", re.I)
# What maps and answers have no use for.
_BACK = re.compile(
    r"^(?:acknowledge?ments?|funding|(?:author|credit author\w*) (?:contributions?|statement)|competing interests?|"
    r"declaration of competing|conflicts? of interest|biograph(?:y|ies)|about the authors?)\b",
    re.I,
)
_STATEMENT = re.compile(r"^(?:Theorem|Lemma|Proposition|Corollary|Definition|Proof|Remark|Algorithm)\b[\s\d.]")
_ABSTRACT = re.compile(r"^a\s?b\s?s\s?t\s?r\s?a\s?c\s?t\b\s*[:.|\u2014\u2013-]*\s*", re.I)
_ITEM = re.compile(r"[•\-\u2013*]\s|\(?\d{1,2}[.)]\s")


@dataclass
class Block:
    region: Region
    page: int
    words: list[Word] = field(default_factory=list)
    run: Run = field(default_factory=Run)

    @property
    def label(self) -> str:
        return self.region.label

    def box(self) -> BBox:
        r = self.region
        return BBox(page=self.page, x0=r.x0, y0=r.y0, x1=r.x1, y1=r.y1)


def local_docmodel(data: bytes, layout: Layout) -> DocModel:
    pages: list[PageInfo] = []
    drawn: list[tuple[list[Region], list[Word]]] = []
    for number in range(1, _count(data) + 1):
        # The page is drawn under pdfium's lock, and read by the model outside it.
        with open_pdf(data) as pdf:
            page = pdf[number - 1]
            width, height = page.get_size()
            image, words = draw(page), page_words(page, number)
        pages.append(PageInfo(n=number, width=width, height=height))
        drawn.append((layout(image, width, height), words))

    hyphens = Hyphens(w for _, words in drawn for w in words)
    blocks = [b for n, (regions, words) in enumerate(drawn, 1) for b in _blocks(regions, words, n, hyphens)]
    return _Reader(pages, blocks, hyphens).read()


def _count(data: bytes) -> int:
    with open_pdf(data) as pdf:
        return len(pdf)


def _blocks(regions: list[Region], words: list[Word], page: int, hyphens: Hyphens) -> list[Block]:
    entries = [r for r in regions if r.label == "reference_content"]
    blocks = [
        Block(r, page)
        for r in regions
        # The box around a whole reference list repeats its entries.
        if r.label != "inline_formula" and not (r.label == "reference" and any(r.overlap(e) > 0.7 for e in entries))
    ]
    stray: list[Word] = []
    for w in words:
        x, y = (w.x0 + w.x1) / 2, (w.y0 + w.y1) / 2
        inside = [
            b for b in blocks if b.region.x0 - 2 <= x <= b.region.x1 + 2 and b.region.y0 - 1 <= y <= b.region.y1 + 1
        ]
        # A figure's own text stays in the figure, so it is never read as prose.
        home = next((b for b in inside if b.label in GRAPHIC), None) or min(
            inside, key=lambda b: b.region.area, default=None
        )
        if home:
            home.words.append(w)
        else:
            stray.append(w)
    _adopt(blocks, stray)
    for b in blocks:
        b.run = flow(lines(b.words), hyphens)
    return [b for b in blocks if b.run.text or b.label in GRAPHIC]


def _adopt(blocks: list[Block], stray: list[Word]) -> None:
    """Gives words just outside a paragraph, such as a line the model cut off, to that paragraph."""
    for w in stray:
        y = (w.y0 + w.y1) / 2
        near = [
            b
            for b in blocks
            if b.label in PROSE | {"reference_content", "figure_title", "paragraph_title"}
            and b.region.x0 - 12 <= w.x0
            and w.x1 <= b.region.x1 + 12
            and max(b.region.y0 - y, y - b.region.y1) < 0.8 * w.height
        ]
        if near:
            min(near, key=lambda b: max(b.region.y0 - y, y - b.region.y1)).words.append(w)


class _Reader:
    def __init__(self, pages: list[PageInfo], blocks: list[Block], hyphens: Hyphens) -> None:
        self.pages = pages
        self.blocks = blocks
        self.hyphens = hyphens
        self.sections: list[Section] = []
        self.sentences: list[Sentence] = []
        self.citations: list[Citation] = []
        self.sizes: dict[str, float] = {}
        self.cites_raised = False

    def read(self) -> DocModel:
        title = next((b for b in self.blocks if b.label == "doc_title" and b.page <= 2), None)
        self.blocks = _joined_heads(_without_furniture(self._without_front(title)), self.hyphens)
        bibliography = self._bibliography()
        self.finder = references.Finder(bibliography)
        self.cites_raised = self._cites_raised()
        self._body()
        figures = self._figures()
        return DocModel(
            parser="local",
            title=title.run.text if title else None,
            pages=self.pages,
            sections=[s for s in self.sections if s.sentence_ids or s.title != "Untitled"],
            sentences=self.sentences,
            bibliography=bibliography,
            citations=self.citations,
            figures=figures,
        )

    def _without_front(self, title: Block | None) -> list[Block]:
        """Leaves out names, addresses and dates printed around the title."""
        first = title.page if title else 1
        opening = next(
            (
                i
                for i, b in enumerate(self.blocks)
                if b.page >= first
                and (
                    b.label == "abstract"
                    or _ABSTRACT.match(b.run.text)
                    or (
                        b.label == "paragraph_title"
                        and re.match(r"(?:abstract|summary|(?:\d|I)\.?\s*introduction)", b.run.text, re.I)
                    )
                )
            ),
            None,
        )
        out = []
        for i, b in enumerate(self.blocks):
            front = b.page < first or (b.page == first and (opening is None or i < opening))
            if b is title or (front and b.label in PROSE | {"paragraph_title"} and not _prose(b.run.text)):
                continue
            if b.page == first and b.label in PROSE and _front_matter(b.run.text):
                continue
            out.append(b)
        return out

    def _bibliography(self) -> list[BibEntry]:
        entries: list[Run] = []
        inside = False
        rest = []
        for b in self.blocks:
            if b.label == "paragraph_title":
                inside = bool(_BIBLIOGRAPHY.match(_NUMBERED.sub("", b.run.text)))
                if inside:
                    continue
            if b.label in {"reference_content", "reference"} or (inside and b.label in PROSE):
                for run in _entries(b, self.hyphens):
                    # An entry carried over to the next column has no label of its own.
                    labelled = references.label_of(run.text)
                    if entries and _continues(entries, run, labelled):
                        join(entries[-1], run, self.hyphens)
                    else:
                        entries.append(run)
            else:
                rest.append(b)
        self.blocks = rest
        out = []
        for n, run in enumerate(entries):
            entry = references.read(run.text, n)
            entry.bboxes = run.boxes()
            out.append(entry)
        return out

    def _body(self) -> None:
        open_run: Run | None = None
        skipping = False
        for b in self.blocks:
            if b.label == "paragraph_title" and _STATEMENT.match(b.run.text):
                b.region.label = "text"
            if b.label == "paragraph_title" and not _CAPTION.match(b.run.text):
                skipping = bool(_BACK.match(_NUMBERED.sub("", b.run.text)))
            if skipping and b.label in PROSE | {"paragraph_title"}:
                continue
            if b.label == "paragraph_title":
                if _CAPTION.match(b.run.text):
                    b.region.label = "figure_title"
                    continue
                if open_run:
                    self._say(open_run)
                open_run = None
                self._head(b)
            elif b.label in PROSE:
                if _CAPTION.match(b.run.text) and re.match(r"\S+\s+\S+\s*[:.|]", b.run.text):
                    b.region.label = "figure_title"
                    continue
                m = _ABSTRACT.match(b.run.text)
                if m and m.end() < len(b.run.text):
                    b.region.label = "abstract"
                    b.run = b.run.cut(m.end(), len(b.run.text))
                if b.label == "abstract" and (not self.sections or self.sections[-1].title != "Abstract"):
                    if open_run:
                        self._say(open_run)
                    open_run = None
                    self._section("Abstract", None, 1, b)
                if open_run and _unfinished(open_run.text, b.run.text):
                    join(open_run, b.run, self.hyphens)
                else:
                    if open_run:
                        self._say(open_run)
                    open_run = b.run
            elif b.label == "display_formula" and open_run:
                self._say(open_run)
                open_run = None
        if open_run:
            self._say(open_run)

    def _section(self, title: str, n: str | None, level: int, b: Block) -> None:
        self.sections.append(
            Section(id=f"h{len(self.sections) + 1:03d}", title=title, n=n, level=level, page=b.page, y=b.region.y0)
        )

    def _head(self, b: Block) -> None:
        text = b.run.text.strip()
        m = _NUMBERED.match(text)
        number = m.group(1).rstrip(".)") if m else None
        title = text[m.end() :] if m else text
        if _ABSTRACT.fullmatch(title):
            return self._section("Abstract", None, 1, b)
        size = statistics.median(w.height for w in b.words) if b.words else 0
        self._section(_spaced(title, self.hyphens.seen).rstrip(" :.") or text, number, self._level(number, m, size), b)

    def _level(self, number: str | None, m: re.Match[str] | None, size: float) -> int:
        romans = any(s.n and re.fullmatch(r"[IVX]{2,}|[IV]", s.n) for s in self.sections)
        if number and m:
            if "." in number:
                level = number.count(".") + 1
            elif m.group(1).endswith(")"):
                level = 3
            else:
                level = 2 if romans and re.fullmatch(r"[A-Z]", number) and number not in "IVX" else 1
            self.sizes.setdefault(str(level), size)
            return level
        # An unnumbered heading ranks with the numbered ones printed at its size.
        for known in sorted(self.sizes):
            if size >= self.sizes[known] - 0.3:
                return int(known)
        if not self.sizes:
            self.sizes["1"] = size
            return 1
        return min(3, int(max(self.sizes)) + 1)

    def _say(self, run: Run, section: str | None = None) -> None:
        if section is None and not self.sections:
            self.sections.append(Section(id="h001", title="Untitled", page=_page(run)))
        current = self.sections[-1] if section is None else None
        for start, end in sentences.spans(run.text):
            part = run.cut(start, end)
            boxes = part.boxes()
            if not boxes or len(part.text) < 3:
                continue
            sid = f"s{len(self.sentences) + 1:04d}"
            self.sentences.append(
                Sentence(
                    id=sid,
                    text=part.text,
                    page=boxes[0].page,
                    section=current.title if current else section,
                    section_id=current.id if current else None,
                    bboxes=boxes,
                    bib_ids=self._cite(part, sid),
                )
            )
            if current:
                current.sentence_ids.append(sid)

    def _cites_raised(self) -> bool:
        """Whether raised numbers cite works here; in a paper that cites in brackets they are exponents."""
        runs = [b.run for b in self.blocks if b.label in PROSE] if self.finder.numbered else []
        raised = {m.bib_id for r in runs for m in self.finder.raised(r.text, _raised(r))}
        return len(raised) > len({m.bib_id for r in runs for m in self.finder.brackets(r.text)})

    def _cite(self, part: Run, sid: str) -> list[str]:
        marks = list(self.finder.brackets(part.text))
        if not marks and self.cites_raised:
            marks = list(self.finder.raised(part.text, _raised(part)))
        if not self.finder.numbered:
            marks += self.finder.names(part.text)
        cited: list[str] = []
        for mark in marks:
            piece = part.cut(mark.start, mark.end)
            if mark.bib_id and mark.bib_id not in cited:
                cited.append(mark.bib_id)
            self.citations.append(
                Citation(bib_id=mark.bib_id, text=piece.text.strip(), sentence_id=sid, bboxes=piece.boxes())
            )
        return cited

    def _figures(self) -> list[FigureInfo]:
        out: list[FigureInfo] = []
        taken: list[Block] = []
        for b in self.blocks:
            m = _CAPTION.match(b.run.text) if b.label == "figure_title" else None
            if not m:
                continue
            kind = "table" if m.group(1).lower().startswith("tab") else "figure"
            extended = b.run.text[: m.start(1)].strip()
            label = f"{extended} {kind.title()} {m.group(2)}".strip()
            if any(f.label == label for f in out):
                continue
            parts = [
                g for g in self.blocks if g.page == b.page and g.label in GRAPHIC and not any(g is t for t in taken)
            ]
            shown = _shown(b, parts, kind)
            taken += shown
            caption = b.run.cut(m.end(), len(b.run.text))
            skip = len(caption.text) - len(caption.text.lstrip(" :.|—–-"))
            caption = caption.cut(skip, len(caption.text))
            out.append(
                FigureInfo(
                    id=f"fig{len(out)}",
                    label=label,
                    kind="table" if kind == "table" else "figure",
                    caption=caption.text or None,
                    page=b.page,
                    bboxes=[_around([b, *shown])],
                )
            )
            self._say(caption, label)
        return out


def _page(run: Run) -> int:
    return next((c.page for c in run.chars if c), 1)


def _prose(text: str) -> bool:
    """Whether this reads as sentences, unlike names and addresses."""
    words = text.split()
    return len(words) >= 30 and sum(w[0].islower() for w in words) > 0.55 * len(words) and "@" not in text


def _front_matter(text: str) -> bool:
    return bool(
        re.match(
            r"(?:received|accepted|published|keywords?|index terms|ccs concepts|acm reference|corresponding author|"
            r"check for updates|open access|https?://|doi\b|copyright|©|e-?mail|manuscript received)",
            text.strip(),
            re.I,
        )
    )


def _unfinished(before: str, after: str) -> bool:
    if _ITEM.match(after) or (_ITEM.match(before) and after[:1].isupper()):
        return False
    if after[:1].islower():
        return True
    return not re.search(r"[.!?:;…][\"'”’)\]\d,–-]*$", before.rstrip())


def _without_furniture(blocks: list[Block]) -> list[Block]:
    """Drops what is printed at the same place on page after page."""
    seen: dict[tuple[str, int], set[int]] = {}

    def places(b: Block) -> list[tuple[str, int]]:
        text = re.sub(r"\d+", "#", b.run.text)
        return [(text, round(b.region.y0 / 12) + d) for d in (0, 1)]

    short = [b for b in blocks if b.label in PROSE | {"paragraph_title"} and len(b.run.text) < 90]
    for b in short:
        for place in places(b):
            seen.setdefault(place, set()).add(b.page)
    repeated = [b for b in short if any(len(seen[p]) >= 3 for p in places(b))]
    return [b for b in blocks if not any(b is r for r in repeated)]


def _joined_heads(blocks: list[Block], hyphens: Hyphens) -> list[Block]:
    """Makes one heading of the lines the model took for several."""
    out: list[Block] = []
    for b in blocks:
        last = out[-1] if out else None
        if (
            last
            and last.label == b.label == "paragraph_title"
            and last.page == b.page
            and b.words
            and last.words
            and not _NUMBERED.match(b.run.text)
        ):
            size, above = (statistics.median(w.height for w in x.words) for x in (b, last))
            gap = b.region.y0 - last.region.y1
            across = min(b.region.x1, last.region.x1) - max(b.region.x0, last.region.x0)
            if abs(size - above) < 0.3 and -0.5 * size < gap < 0.5 * size and across > 0:
                join(last.run, b.run, hyphens)
                last.words += b.words
                last.region.y1 = b.region.y1
                continue
        out.append(b)
    return out


def _entries(b: Block, hyphens: Hyphens) -> list[Run]:
    """The references in a block; a list the model left whole is cut where labels or hanging lines begin."""
    if b.label == "reference_content":
        return [b.run]
    rows = lines(b.words)
    left = min((row[0].x0 for row in rows), default=0)
    labelled = sum(references.label_of(" ".join(w.text for w in row[:3])) is not None for row in rows) >= 2
    groups: list[list[list[Word]]] = []
    for row in rows:
        starts = (
            references.label_of(" ".join(w.text for w in row[:3])) is not None if labelled else row[0].x0 < left + 4
        )
        if starts or not groups:
            groups.append([row])
        else:
            groups[-1].append(row)
    return [flow(g, hyphens) for g in groups]


def _continues(entries: list[Run], run: Run, label: str | None) -> bool:
    if label:
        return False
    had = sum(references.label_of(e.text) is not None for e in entries[-5:])
    if had >= min(3, len(entries)):
        return True
    return run.text[:1].islower() or bool(re.match(r"[\d(]", run.text)) or not re.search(r"[.\d)]$", entries[-1].text)


def _raised(part: Run) -> list[bool]:
    """Which characters are printed small and high beside the full-size ones."""
    real = [c for c in part.chars if c]
    if not real:
        return [False] * len(part.chars)
    usual = statistics.median(c.y1 - c.y0 for c in real)
    out, base = [], None
    for c in part.chars:
        small = c is not None and (c.y1 - c.y0) < 0.8 * usual
        if c is not None and not small:
            base = c
        out.append(bool(small and c and (base is None or c.y1 < base.y1 - 0.15 * usual or c.page != base.page)))
    return out


def _shown(caption: Block, graphics: list[Block], kind: str) -> list[Block]:
    """The pictures a caption names: the nearest one, and the others in its group."""

    def gap(a: Region, b: Region) -> float:
        return max(0.0, a.y0 - b.y1, b.y0 - a.y1) + max(0.0, a.x0 - b.x1, b.x0 - a.x1)

    wanted = [g for g in graphics if (g.label == "table") == (kind == "table")] or graphics
    wanted = [g for g in wanted if gap(g.region, caption.region) < 60]
    if not wanted:
        return []
    group = [min(wanted, key=lambda g: gap(g.region, caption.region))]
    above = group[0].region.y1 <= caption.region.y0 + 5
    for g in sorted(wanted, key=lambda g: gap(g.region, caption.region)):
        same_side = (g.region.y1 <= caption.region.y0 + 5) == above
        if g is not group[0] and same_side and any(gap(g.region, other.region) < 25 for other in group):
            group.append(g)
    return group


def _around(blocks: Iterable[Block]) -> BBox:
    boxes = [b.box() for b in blocks]
    return BBox(
        page=boxes[0].page,
        x0=min(b.x0 for b in boxes),
        y0=min(b.y0 for b in boxes),
        x1=max(b.x1 for b in boxes),
        y1=max(b.y1 for b in boxes),
    )


def _spaced(title: str, seen: Counter[str]) -> str:
    """Small capitals come out as "I NTRODUCTION"; this closes the gap, but not after the word "A"."""

    def close(m: re.Match[str]) -> str:
        rest = m[2].lower()
        # The heading itself counts once.
        article = m[1] == "A" and seen[rest] > max(1, seen[f"a{rest}"])
        return m[0] if article else m[1]

    return re.sub(r"\b([A-Z]) (?=([A-Z]{2,})\b)", close, title)


__all__ = ["Char", "local_docmodel"]

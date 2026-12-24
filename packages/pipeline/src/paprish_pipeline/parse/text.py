"""The characters of a page with their places, gathered into lines and running text."""

# ruff: noqa: RUF001

import ctypes
import math
import re
import statistics
from collections import Counter
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field

import pypdfium2 as pdfium
import pypdfium2.raw as pdfium_c

from papergraph import BBox
from paprish_pipeline.parse.pdf import Frame

# pdfium marks a hyphen it takes for a line break with either of these.
BROKEN_HYPHEN = "\x02￾"
_LIGATURES = {
    "ﬀ": "ff", "ﬁ": "fi", "ﬂ": "fl", "ﬃ": "ffi", "ﬄ": "ffl", "ﬅ": "st", "ﬆ": "st",
}  # fmt: skip


@dataclass(slots=True)
class Char:
    text: str
    page: int
    x0: float
    y0: float
    x1: float
    y1: float


@dataclass(slots=True)
class Word:
    chars: list[Char]
    # Its place in the PDF's own order, and whether the PDF has a space after it.
    at: int = 0
    spaced: bool = False

    @property
    def text(self) -> str:
        return "".join(c.text for c in self.chars)

    @property
    def x0(self) -> float:
        return min(c.x0 for c in self.chars)

    @property
    def x1(self) -> float:
        return max(c.x1 for c in self.chars)

    @property
    def y0(self) -> float:
        return min(c.y0 for c in self.chars)

    @property
    def y1(self) -> float:
        return max(c.y1 for c in self.chars)

    @property
    def height(self) -> float:
        return statistics.median(c.y1 - c.y0 for c in self.chars)


@dataclass
class Run:
    """Text whose every character knows its place; None stands for a space the parser added."""

    text: str = ""
    chars: list[Char | None] = field(default_factory=list)

    def add(self, text: str, char: Char | None) -> None:
        self.text += text
        self.chars.extend([char] * len(text))

    def extend(self, other: Run) -> None:
        self.text += other.text
        self.chars.extend(other.chars)

    def cut(self, start: int, end: int) -> Run:
        return Run(self.text[start:end], self.chars[start:end])

    def boxes(self) -> list[BBox]:
        """One box per printed line."""
        out: list[BBox] = []
        for c in self.chars:
            if c is None:
                continue
            last = out[-1] if out else None
            middle = (c.y0 + c.y1) / 2
            if (
                last
                and last.page == c.page
                and last.y0 <= middle <= last.y1
                and c.x0 - last.x1 + (last.x1 - last.x0) >= -1
                and c.x0 - last.x1 < 3 * (c.y1 - c.y0)
            ):
                last.x1 = max(last.x1, c.x1)
                last.y0, last.y1 = min(last.y0, c.y0), max(last.y1, c.y1)
            else:
                out.append(BBox(page=c.page, x0=c.x0, y0=c.y0, x1=c.x1, y1=c.y1))
        return out


def page_words(page: pdfium.PdfPage, number: int) -> list[Word]:
    """Words in the order the PDF draws them, with boxes from the top left; text that shows tilted is left out."""
    textpage = page.get_textpage()
    frame = Frame.of(page)
    turned = math.radians(frame.rotation)
    rect = pdfium_c.FS_RECTF()
    words: list[Word] = []
    current: list[Char] = []

    def close(spaced: bool = False) -> None:
        nonlocal current
        if current:
            words.append(Word(current, len(words), spaced))
        current = []

    for i in range(textpage.count_chars()):
        code = pdfium_c.FPDFText_GetUnicode(textpage, i)
        text = chr(code) if code else ""
        if text in BROKEN_HYPHEN and text:
            text = "-"
        if not text or text.isspace() or not text.isprintable():
            close(spaced=text == " ")
            continue
        if abs((pdfium_c.FPDFText_GetCharAngle(textpage, i) + turned) % 6.2832 - 3.1416) < 3.04:
            continue
        pdfium_c.FPDFText_GetLooseCharBox(textpage, i, ctypes.byref(rect))
        if rect.right <= rect.left or rect.top <= rect.bottom:
            continue
        char = Char(_LIGATURES.get(text, text), number, *frame.place(rect.left, rect.bottom, rect.right, rect.top))
        if current:
            last = current[-1]
            tall = max(char.y1 - char.y0, last.y1 - last.y0)
            if char.x0 - last.x1 > 0.6 * tall or char.x0 < last.x0 - tall or abs(char.y0 - last.y0) > 1.2 * tall:
                close()
        current.append(char)
    close()
    textpage.close()
    return words


def lines(words: Sequence[Word]) -> list[list[Word]]:
    """Printed lines from the top, each from the left; raised and lowered characters stay with their line."""
    if not words:
        return []
    usual = statistics.median(w.height for w in words)
    found: list[list[Word]] = []
    for w in sorted(words, key=lambda w: -w.height):
        middle = (w.y0 + w.y1) / 2
        best, score = None, 0.0
        for line in found:
            full = [x for x in line if x.height > 0.75 * usual] or line
            top, bottom = statistics.median(x.y0 for x in full), statistics.median(x.y1 for x in full)
            shared = min(bottom, w.y1) - max(top, w.y0)
            part = shared / min(bottom - top, w.y1 - w.y0)
            near = part - abs(middle - (top + bottom) / 2) / usual
            if part > 0.5 and (best is None or near > score):
                best, score = line, near
        if best is None:
            found.append([w])
        else:
            best.append(w)
    for line in found:
        line.sort(key=lambda w: w.x0)
    return sorted(found, key=lambda line: statistics.median(w.y0 for w in line))


class Hyphens:
    """Decides whether a hyphen at a line's end belongs to the word, from how the paper writes it elsewhere."""

    def __init__(self, words: Iterable[Word]) -> None:
        self.seen = Counter(w.text.strip(".,;:()[]\"'“”").lower() for w in words)

    def keep(self, left: str, right: str) -> bool:
        head = re.split(r"[\s(\[“\"]", left)[-1].lower()
        tail = re.split(r"[\s.,;:)\]”\"]", right, maxsplit=1)[0].lower()
        if not tail or not right[0].islower():
            return True
        joined, apart = self.seen[head + tail], self.seen[f"{head}-{tail}"]
        if not joined and not apart:
            # Two whole words, as in "representation-learning", are a compound.
            return min(len(head), len(tail)) > 3 and bool(self.seen[head] and self.seen[tail])
        return apart > joined or (apart == joined and "-" in head)


def flow(rows: Iterable[Sequence[Word]], hyphens: Hyphens) -> Run:
    """Lines as running text, with words broken over two lines made whole."""
    run = Run()
    for row in rows:
        join(run, _line(row), hyphens)
    return run


def join(run: Run, more: Run, hyphens: Hyphens) -> None:
    if not more.text:
        return
    if run.text:
        if len(run.text) > 1 and run.text[-1] in "-‐" and run.text[-2].isalpha():
            if not hyphens.keep(run.text[:-1], more.text):
                run.text = run.text[:-1]
                run.chars.pop()
        elif run.text[-1] not in "–—/" or not more.text[0].isalnum():
            run.add(" ", None)
    run.extend(more)


def _apart(before: Word, word: Word) -> bool:
    """Whether the PDF itself puts a space between two words set too tightly to show one."""
    alike = min(before.height, word.height) > 0.85 * max(before.height, word.height)
    return (
        before.spaced
        and word.at == before.at + 1
        and alike
        and word.chars[0].text.isalnum()
        and len(before.chars) > 1
        and len(word.chars) > 1
    )


def _line(row: Sequence[Word]) -> Run:
    run = Run()
    for i, word in enumerate(row):
        before = row[i - 1]
        if i and (word.x0 - before.x1 > 0.08 * word.height or _apart(before, word)):
            run.add(" ", None)
        for c in word.chars:
            run.add(c.text, c)
    return run

"""Page geometry and a plain fallback parse, with pypdfium2 (Apache/BSD; PyMuPDF is AGPL)."""

import re
import struct
import threading
import zlib
from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass

import pypdfium2 as pdfium
import pypdfium2.raw as pdfium_c

from papergraph import BBox, DocModel, PageInfo, Section, Sentence

_SENTENCE_END = re.compile(r"(?<=[.!?])\s+(?=[A-Z(\[])")
_WS = re.compile(r"\s+")


# What pdfium writes in its text for a hyphen that breaks a word over two lines.
LINE_HYPHEN = 0xFFFE

# PDFium is not thread-safe, and parsing runs in worker threads.
_PDFIUM = threading.Lock()


class PdfError(ValueError):
    pass


@contextmanager
def open_pdf(data: bytes) -> Iterator[pdfium.PdfDocument]:
    if not data.startswith(b"%PDF"):
        raise PdfError("not a PDF file")
    with _PDFIUM:
        try:
            pdf = pdfium.PdfDocument(data)
        except pdfium.PdfiumError as exc:
            raise PdfError(f"cannot open PDF: {exc}") from exc
        try:
            yield pdf
        finally:
            pdf.close()


@dataclass(frozen=True)
class Frame:
    """The part of a page that shows, in the PDF's own space, and how far the page is turned clockwise."""

    left: float
    bottom: float
    right: float
    top: float
    rotation: int = 0

    @classmethod
    def of(cls, page: pdfium.PdfPage) -> Frame:
        left, bottom, right, top = page.get_bbox()
        return cls(left, bottom, right, top, page.get_rotation())

    def place(self, x0: float, y0: float, x1: float, y1: float) -> tuple[float, float, float, float]:
        """Where a rectangle of the PDF's space shows: left, top, right and bottom, from the visible top left."""
        match self.rotation:
            case 90:
                return y0 - self.bottom, x0 - self.left, y1 - self.bottom, x1 - self.left
            case 180:
                return self.right - x1, y0 - self.bottom, self.right - x0, y1 - self.bottom
            case 270:
                return self.top - y1, self.right - x1, self.top - y0, self.right - x0
        return x0 - self.left, self.top - y1, x1 - self.left, self.top - y0


def page_frames(data: bytes) -> list[Frame]:
    with open_pdf(data) as pdf:
        return [Frame.of(pdf[i]) for i in range(len(pdf))]


def page_png(data: bytes, width: int, page: int = 0, box: BBox | None = None) -> bytes:
    """One page, counted from 0, or the part of it in `box`, drawn `width` pixels wide."""
    with open_pdf(data) as pdf:
        if not 0 <= page < len(pdf):
            raise PdfError(f"the PDF has no page {page + 1}")
        drawn = pdf[page]
        w, h = drawn.get_width(), drawn.get_height()
        left, top, right, bottom = (
            (max(0, box.x0), max(0, box.y0), min(w, box.x1), min(h, box.y1)) if box else (0, 0, w, h)
        )
        if right - left < 1 or bottom - top < 1:
            raise PdfError("that part of the page is empty")
        bitmap = drawn.render(scale=width / (right - left), crop=(left, h - bottom, w - right, top), rev_byteorder=True)
        w, h, stride, channels = bitmap.width, bitmap.height, bitmap.stride, bitmap.n_channels
        raw = bytes(bitmap.buffer)
    return _png(raw, w, h, stride, channels)


def _png(raw: bytes, width: int, height: int, stride: int, channels: int) -> bytes:
    """A minimal PNG encoder, so previews need no imaging library."""
    rows = b"".join(b"\0" + raw[y * stride : y * stride + width * channels] for y in range(height))

    def chunk(kind: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))

    colour = 6 if channels == 4 else 2
    header = struct.pack(">IIBBBBB", width, height, 8, colour, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows, 6)) + chunk(b"IEND", b"")


@dataclass
class PdfMeta:
    title: str | None
    authors: list[str]


def pdf_meta(data: bytes) -> PdfMeta:
    with open_pdf(data) as pdf:
        meta = pdf.get_metadata_dict(skip_empty=True)
    authors = [a.strip() for a in re.split(r",|;| and ", meta.get("Author", "")) if a.strip()]
    return PdfMeta(title=meta.get("Title") or None, authors=authors)


def page_text(textpage: pdfium.PdfTextPage) -> tuple[str, list[int]]:
    """The page's text, and pdfium's index of each of its characters."""
    # pdfium's own text leaves some characters out, so its indexes cannot be matched to places afterwards.
    units = [pdfium_c.FPDFText_GetUnicode(textpage, i) for i in range(textpage.count_chars())]
    text: list[str] = []
    indexes: list[int] = []
    for i, unit in enumerate(units):
        if 0xD800 <= unit < 0xDC00 and i + 1 < len(units) and 0xDC00 <= units[i + 1] < 0xE000:
            unit = 0x10000 + ((unit - 0xD800) << 10) + units[i + 1] - 0xDC00
        elif unit == 0x02 and pdfium_c.FPDFText_IsHyphen(textpage, i):
            unit = LINE_HYPHEN
        if unit and not 0xD800 <= unit < 0xE000:
            text.append(chr(unit))
            indexes.append(i)
    return "".join(text), indexes


def line_boxes(page: pdfium.PdfPage, textpage: pdfium.PdfTextPage, indexes: Iterable[int], page_no: int) -> list[BBox]:
    """One box per printed line for the characters at pdfium's `indexes`."""
    frame = Frame.of(page)
    boxes: list[BBox] = []
    for i in indexes:
        left, y0, right, y1 = frame.place(*textpage.get_charbox(i))
        if right <= left:
            continue
        last = boxes[-1] if boxes else None
        if last and y0 < last.y1 and y1 > last.y0 and left >= last.x0 - 1:
            last.x1 = max(last.x1, right)
            last.y0 = min(last.y0, y0)
            last.y1 = max(last.y1, y1)
        else:
            boxes.append(BBox(page=page_no, x0=left, y0=y0, x1=right, y1=y1))
    return boxes


def pdfium_docmodel(data: bytes) -> DocModel:
    """Plain sentences with boxes, one section per page; used when the layout reader cannot read the PDF."""
    pages: list[PageInfo] = []
    sentences: list[Sentence] = []
    sections: list[Section] = []
    with open_pdf(data) as pdf:
        for index in range(len(pdf)):
            page = pdf[index]
            pages.append(PageInfo(n=index + 1, width=page.get_width(), height=page.get_height()))
            textpage = page.get_textpage()
            text, indexes = page_text(textpage)
            section = Section(id=f"h{index + 1:03d}", title=f"Page {index + 1}", page=index + 1)
            cursor = 0
            for chunk in _SENTENCE_END.split(text):
                at = text.find(chunk, cursor)
                cursor = at + len(chunk) if at >= 0 else cursor
                clean = _WS.sub(" ", chunk).strip()
                if len(clean) < 3 or at < 0:
                    continue
                sid = f"s{len(sentences) + 1:04d}"
                sentences.append(
                    Sentence(
                        id=sid,
                        text=clean,
                        page=index + 1,
                        section=section.title,
                        section_id=section.id,
                        bboxes=line_boxes(page, textpage, indexes[at : at + len(chunk)], index + 1),
                    )
                )
                section.sentence_ids.append(sid)
            sections.append(section)
            textpage.close()
            page.close()
    return DocModel(parser="pdfium", pages=pages, sections=sections, sentences=sentences)

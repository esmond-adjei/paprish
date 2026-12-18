"""Page geometry and a plain fallback parse, with pypdfium2 (Apache/BSD; PyMuPDF is AGPL)."""

import re
import struct
import threading
import zlib
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass

import pypdfium2 as pdfium

from papergraph import BBox, DocModel, PageInfo, Section, Sentence

_SENTENCE_END = re.compile(r"(?<=[.!?])\s+(?=[A-Z(\[])")
_WS = re.compile(r"\s+")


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


def page_info(data: bytes) -> list[PageInfo]:
    with open_pdf(data) as pdf:
        return [PageInfo(n=i + 1, width=pdf[i].get_width(), height=pdf[i].get_height()) for i in range(len(pdf))]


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


def line_boxes(textpage: pdfium.PdfTextPage, start: int, end: int, page_no: int, height: float) -> list[BBox]:
    """Merges character boxes into one box per printed line; pdfium's origin is bottom left, ours is top left."""
    boxes: list[BBox] = []
    for i in range(start, end):
        left, bottom, right, top = textpage.get_charbox(i)
        if right <= left:
            continue
        y0, y1 = height - top, height - bottom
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
            height = page.get_height()
            pages.append(PageInfo(n=index + 1, width=page.get_width(), height=height))
            textpage = page.get_textpage()
            text = textpage.get_text_range()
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
                        bboxes=line_boxes(textpage, at, at + len(chunk), index + 1, height),
                    )
                )
                section.sentence_ids.append(sid)
            sections.append(section)
            textpage.close()
            page.close()
    return DocModel(parser="pdfium", pages=pages, sections=sections, sentences=sentences)

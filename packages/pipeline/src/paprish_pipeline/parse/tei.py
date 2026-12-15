"""GROBID TEI (with sentence segmentation and coordinates) to a DocModel."""

import re
from collections.abc import Iterator

from lxml import etree

from papergraph import BBox, BibEntry, Citation, DocModel, FigureInfo, PageInfo, Section, Sentence

NS = {"t": "http://www.tei-c.org/ns/1.0"}
_XML_ID = "{http://www.w3.org/XML/1998/namespace}id"
_WS = re.compile(r"\s+")
_FIG_LABEL = re.compile(r"(Figure|Fig\.|Table)\s*(\d+[a-z]?)", re.IGNORECASE)


def _text(el: etree._Element | None) -> str:
    return _WS.sub(" ", "".join(el.itertext())).strip() if el is not None else ""


def parse_coords(value: str | None) -> list[BBox]:
    """GROBID writes `page,x,y,w,h` groups separated by ';', in PDF points from the top left."""
    boxes: list[BBox] = []
    for group in (value or "").split(";"):
        parts = group.split(",")
        if len(parts) != 5:
            continue
        try:
            page, x, y, w, h = int(parts[0]), *(float(p) for p in parts[1:])
        except ValueError:
            continue
        boxes.append(BBox(page=page, x0=x, y0=y, x1=x + w, y1=y + h))
    return boxes


def _persons(parent: etree._Element) -> list[str]:
    names = []
    for pers in parent.findall(".//t:author/t:persName", NS):
        fore = " ".join(_text(f) for f in pers.findall("t:forename", NS))
        sur = _text(pers.find("t:surname", NS))
        name = f"{fore} {sur}".strip()
        if name:
            names.append(name)
    return names


def _year(bibl: etree._Element) -> int | None:
    for date in bibl.findall(".//t:imprint/t:date", NS):
        m = re.match(r"(\d{4})", date.get("when") or _text(date))
        if m:
            return int(m.group(1))
    return None


def _bib(bibl: etree._Element) -> BibEntry:
    title = _text(bibl.find("t:analytic/t:title", NS)) or _text(bibl.find("t:monogr/t:title", NS))
    venue = _text(bibl.find("t:monogr/t:title", NS)) if bibl.find("t:analytic", NS) is not None else None
    if not title:
        # GROBID sometimes puts the title in the report note, e.g. "Layer normalization. arXiv preprint".
        note = _text(bibl.find("t:note[@type='report_type']", NS))
        title = note.split(". ")[0] if note else ""
    arxiv = _text(bibl.find(".//t:idno[@type='arXiv']", NS)).removeprefix("arXiv:") or None
    doi = _text(bibl.find(".//t:idno[@type='DOI']", NS)) or None
    raw = _text(bibl.find("t:note[@type='raw_reference']", NS)) or None
    return BibEntry(
        id=bibl.get(_XML_ID) or "",
        title=title or None,
        authors=_persons(bibl),
        year=_year(bibl),
        venue=venue or None,
        doi=doi,
        arxiv_id=arxiv,
        raw=raw,
        bboxes=parse_coords(bibl.get("coords")),
    )


# A first-page footnote GROBID folds into a heading, such as "I. INTRODUCTION This paper has been submitted to...".
_PUBLICATION_NOTE = re.compile(
    r"\s+(?:This (?:paper|work|article|manuscript|research)\b|Manuscript received\b|Accepted\b|Submitted to\b|"
    r"Preprint\b|Copyright\b|©|\*?Corresponding author\b|Published in\b|To appear in\b).*$",
    re.IGNORECASE,
)


def clean_heading(title: str) -> str:
    m = _PUBLICATION_NOTE.search(title)
    # A note is a sentence; a short tail such as "Why This Work Matters" is the heading itself.
    if not m or len(m.group(0).split()) < 6 or not title[: m.start()].strip():
        return title
    return title[: m.start()].strip()


def _heading_level(n: str | None) -> int:
    return n.count(".") + 1 if n else 1


def _divs(root: etree._Element) -> Iterator[tuple[etree._Element, str | None, str | None]]:
    """Yields (div, heading title, heading number) for the abstract, then each body div in order."""
    for div in root.findall(".//t:profileDesc/t:abstract/t:div", NS):
        yield div, "Abstract", None
    body = root.find(".//t:text/t:body", NS)
    if body is None:
        return
    for div in body.findall("t:div", NS):
        head = div.find("t:head", NS)
        yield div, (clean_heading(_text(head)) or None), (head.get("n") if head is not None else None)


def tei_to_docmodel(tei: bytes, pages: list[PageInfo]) -> DocModel:
    root = etree.fromstring(tei)
    title = _text(root.find(".//t:teiHeader//t:titleStmt/t:title", NS)) or None
    header_bibl = root.find(".//t:teiHeader//t:sourceDesc/t:biblStruct", NS)
    authors = _persons(header_bibl) if header_bibl is not None else []

    bibliography = [_bib(b) for b in root.findall(".//t:back//t:listBibl/t:biblStruct", NS)]
    bib_ids = {b.id for b in bibliography}

    sentences: list[Sentence] = []
    sections: list[Section] = []
    citations: list[Citation] = []
    labels: dict[str, str] = {}
    current: Section | None = None

    for div, head_title, head_n in _divs(root):
        if head_title is not None or current is None:
            head = div.find("t:head", NS)
            boxes = parse_coords(head.get("coords")) if head is not None else []
            current = Section(
                id=f"h{len(sections) + 1:03d}",
                title=head_title or "Untitled",
                n=head_n,
                level=_heading_level(head_n),
                page=boxes[0].page if boxes else 1,
                y=boxes[0].y0 if boxes else 0,
            )
            sections.append(current)
        for s_el in div.findall(".//t:p/t:s", NS) + div.findall("t:s", NS):
            text = _text(s_el)
            if not text:
                continue
            boxes = parse_coords(s_el.get("coords"))
            sid = f"s{len(sentences) + 1:04d}"
            cited: list[str] = []
            for ref in s_el.findall("t:ref[@type='bibr']", NS):
                target = (ref.get("target") or "").removeprefix("#") or None
                marker = _text(ref)
                bib = target if target in bib_ids else None
                if bib and bib not in cited:
                    cited.append(bib)
                if bib and bib not in labels:
                    labels[bib] = marker.strip(" ,;")
                citations.append(
                    Citation(bib_id=bib, text=marker, sentence_id=sid, bboxes=parse_coords(ref.get("coords")))
                )
            sentences.append(
                Sentence(
                    id=sid,
                    text=text,
                    page=boxes[0].page if boxes else current.page,
                    section=current.title,
                    section_id=current.id,
                    bboxes=boxes,
                    bib_ids=cited,
                )
            )
            current.sentence_ids.append(sid)

    for b in bibliography:
        if b.id in labels:
            b.label = _bracket(labels[b.id])

    figures: list[FigureInfo] = []
    for fig in root.findall(".//t:text//t:figure", NS):
        head = _text(fig.find("t:head", NS)).rstrip(" :")
        boxes = parse_coords(fig.get("coords"))
        if not boxes:
            continue
        # GROBID can glue text from inside the figure onto its label, e.g. "ScaledFigure 2".
        m = _FIG_LABEL.search(head)
        kind = "table" if fig.get("type") == "table" or (m and m.group(1).lower() == "table") else "figure"
        head = f"{'Table' if kind == 'table' else 'Figure'} {m.group(2)}" if m else head
        label = head or kind.title()
        for s_el in fig.findall("t:figDesc//t:s", NS):
            text = _text(s_el)
            sboxes = parse_coords(s_el.get("coords")) or boxes[:1]
            if not text:
                continue
            sid = f"s{len(sentences) + 1:04d}"
            sentences.append(Sentence(id=sid, text=text, page=sboxes[0].page, section=label, bboxes=sboxes))
        figures.append(
            FigureInfo(
                id=fig.get(_XML_ID) or f"fig{len(figures)}",
                label=label,
                kind=kind,
                caption=_text(fig.find("t:figDesc", NS)) or None,
                page=boxes[0].page,
                bboxes=boxes,
            )
        )

    return DocModel(
        parser="grobid",
        title=title,
        authors=authors,
        pages=pages,
        sections=[s for s in sections if s.sentence_ids or s.title != "Untitled"],
        sentences=sentences,
        bibliography=bibliography,
        citations=citations,
        figures=figures,
    )


def _bracket(marker: str) -> str:
    """Normalises a citation marker such as '[35,' or '5]' to '[35]'; author-year markers pass through."""
    core = marker.strip("[](), ;")
    return f"[{core}]" if core.isdigit() else core

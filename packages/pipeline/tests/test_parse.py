from pathlib import Path
from typing import cast

import httpx2
import pytest

from papergraph import DocModel
from paprish_pipeline import parse
from paprish_pipeline.parse import layout as layout_module
from paprish_pipeline.parse import parse_pdf
from paprish_pipeline.parse.layout import Layout
from paprish_pipeline.parse.pdf import PdfError, page_info, pdf_meta
from paprish_pipeline.parse.tei import clean_heading, parse_coords
from paprish_pipeline.testing import TEI, make_pdf, small_doc


def test_tei_sentences_sections_and_boxes() -> None:
    doc = small_doc()
    assert (doc.title, doc.authors) == ("Small Paper", ["Ada Lovelace"])
    assert [s.id for s in doc.sentences] == [f"s{i:04d}" for i in range(1, 8)]
    assert [(s.title, s.n, s.level, s.page) for s in doc.sections] == [
        ("Abstract", None, 1, 1),
        ("Introduction", "1", 1, 1),
        ("Results", "2.1", 2, 2),
    ]
    assert doc.sections[1].sentence_ids == ["s0002", "s0003", "s0004"]
    box = doc.sentences[1].bboxes[0]
    assert (len(doc.sentences[1].bboxes), box.x0, box.y0, box.x1, box.y1) == (2, 10, 70, 210, 80)


def test_tei_citations_link_to_the_bibliography() -> None:
    doc = small_doc()
    assert doc.sentences[1].bib_ids == ["b0"]
    assert [c.bib_id for c in doc.citations] == ["b0", None]
    bib = doc.bibliography[0]
    assert (bib.label, bib.title, bib.year, bib.venue, bib.arxiv_id) == (
        "[1]",
        "Fast sorts",
        1952,
        "Journal of Sorting",
        "1234.56789",
    )


def test_tei_figure_label_drops_glued_text() -> None:
    doc = small_doc()
    assert [(f.label, f.kind, f.page) for f in doc.figures] == [("Figure 1", "figure", 2)]
    assert doc.sentences[-1].section == "Figure 1"


def test_bad_coords_are_skipped() -> None:
    assert parse_coords(None) == []
    assert len(parse_coords("1,2,3;x,1,1,1,1;1,1,1,1,1")) == 1


def test_pdf_metadata_and_bad_files() -> None:
    pdf = make_pdf(["Hello."])
    assert (pdf_meta(pdf).title, pdf_meta(pdf).authors) == ("Tiny", ["Ada Lovelace", "Grace Hopper"])
    assert [(p.n, p.width, p.height) for p in page_info(pdf)] == [(1, 612, 792)]
    for bad in (b"hello", b"%PDF-1.4 truncated"):
        with pytest.raises(PdfError):
            page_info(bad)


async def test_parse_uses_grobid() -> None:
    async with httpx2.AsyncClient(transport=httpx2.MockTransport(lambda _: httpx2.Response(200, content=TEI))) as c:
        doc = await parse_pdf(make_pdf(["Hello."]), "http://grobid", client=c)
    assert doc.parser == "grobid"


@pytest.mark.parametrize("status", [503, 204])
async def test_parse_falls_back_to_pdfium(status: int) -> None:
    pdf = make_pdf(["First sentence here.", "Second sentence here."])
    async with httpx2.AsyncClient(transport=httpx2.MockTransport(lambda _: httpx2.Response(status))) as c:
        doc = await parse_pdf(pdf, "http://grobid", client=c)
    assert doc.parser == "pdfium"
    assert [s.text for s in doc.sentences] == ["First sentence here.", "Second sentence here."]
    first, second = (s.bboxes[0] for s in doc.sentences)
    assert 70 < first.x0 < 74
    assert 80 < first.y0 < first.y1 < second.y1 < 112


@pytest.mark.parametrize(
    ("raw", "clean"),
    [
        (
            "I. INTRODUCTION This paper has been submitted to IEEE International Conference on Communications 2025.",
            "I. INTRODUCTION",
        ),
        ("Introduction Manuscript received May 3, 2024; revised June 1, 2024.", "Introduction"),
        ("Why This Work Matters", "Why This Work Matters"),
    ],
)
def test_a_folded_in_publication_note_leaves_the_heading(raw: str, clean: str) -> None:
    assert clean_heading(raw) == clean


async def test_the_layout_reader_reads_first_and_grobid_takes_over_when_it_fails(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def broken(data: bytes, layout: Layout) -> DocModel:
        raise ValueError("an odd PDF")

    layout = cast(Layout, object())
    monkeypatch.setattr(parse, "local_docmodel", lambda data, layout: small_doc())
    assert (await parse_pdf(b"%PDF", "http://grobid", layout)).sentences == small_doc().sentences
    monkeypatch.setattr(parse, "local_docmodel", broken)
    async with httpx2.AsyncClient(transport=httpx2.MockTransport(lambda _: httpx2.Response(200, content=TEI))) as c:
        assert (await parse_pdf(make_pdf(["Hello."]), "http://grobid", layout, c)).parser == "grobid"


def test_a_model_downloaded_after_a_first_look_is_loaded(tmp_path: Path) -> None:
    assert layout_module.load(tmp_path) is None
    (tmp_path / layout_module.MODEL_FILE).write_bytes(b"not a model")
    with pytest.raises(Exception, match=r"(?i)protobuf|invalid|load"):
        layout_module.load(tmp_path)

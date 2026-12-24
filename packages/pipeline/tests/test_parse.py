from pathlib import Path
from typing import cast

import pytest

from papergraph import DocModel
from paprish_pipeline import parse
from paprish_pipeline.parse import layout as layout_module
from paprish_pipeline.parse import parse_pdf
from paprish_pipeline.parse.layout import Layout
from paprish_pipeline.parse.locate import Quote, find_quotes
from paprish_pipeline.parse.pdf import Frame, PdfError, open_pdf, page_frames, pdf_meta
from paprish_pipeline.parse.text import page_words
from paprish_pipeline.testing import make_pdf, small_doc


def test_pdf_metadata_and_bad_files() -> None:
    pdf = make_pdf(["Hello."])
    assert (pdf_meta(pdf).title, pdf_meta(pdf).authors) == ("Tiny", ["Ada Lovelace", "Grace Hopper"])
    assert page_frames(pdf) == [Frame(0, 0, 612, 792)]
    for bad in (b"hello", b"%PDF-1.4 truncated"):
        with pytest.raises(PdfError):
            page_frames(bad)


@pytest.mark.parametrize(
    ("box", "start"),
    [
        ("/MediaBox [0 0 700 900] /CropBox [50 60 662 852]", "122 760 Td"),
        ("/MediaBox [50 60 662 852]", "122 760 Td"),
        ("/MediaBox [0 0 792 612] /Rotate 90", "0 1 -1 0 92 72 Tm"),
        ("/MediaBox [0 0 612 792] /Rotate 180", "-1 0 0 -1 540 92 Tm"),
        ("/MediaBox [0 0 792 612] /Rotate 270", "0 -1 1 0 700 540 Tm"),
    ],
)
async def test_boxes_are_where_the_page_shows_the_text(box: str, start: str) -> None:
    async def places(pdf: bytes) -> list[float]:
        doc = await parse_pdf(pdf, None)
        (found,) = find_quotes(pdf, [Quote("Second sentence here.", 1)])
        with open_pdf(pdf) as opened:
            words = page_words(opened[0], 1)
        assert [w.text for w in words] == ["First", "sentence", "here.", "Second", "sentence", "here."]
        boxes = [b for s in doc.sentences for b in s.bboxes] + (found or [])
        return [doc.pages[0].width, doc.pages[0].height] + [
            v for b in [*boxes, *words] for v in (b.x0, b.y0, b.x1, b.y1)
        ]

    lines = ["First sentence here.", "Second sentence here."]
    assert await places(make_pdf(lines, box=box, start=start)) == pytest.approx(await places(make_pdf(lines)), abs=0.01)


async def test_without_the_reader_a_pdf_opens_as_plain_text() -> None:
    pdf = make_pdf(["First sentence here.", "Second sentence here."])
    doc = await parse_pdf(pdf, None)
    assert doc.parser == "pdfium"
    assert [s.text for s in doc.sentences] == ["First sentence here.", "Second sentence here."]
    first, second = (s.bboxes[0] for s in doc.sentences)
    assert 70 < first.x0 < 74
    assert 80 < first.y0 < first.y1 < second.y1 < 112


async def test_the_layout_reader_reads_and_plain_text_takes_over_when_it_fails(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def broken(data: bytes, layout: Layout) -> DocModel:
        raise ValueError("an odd PDF")

    layout = cast(Layout, object())
    monkeypatch.setattr(parse, "local_docmodel", lambda data, layout: small_doc())
    assert (await parse_pdf(b"%PDF", layout)).sentences == small_doc().sentences
    monkeypatch.setattr(parse, "local_docmodel", broken)
    assert (await parse_pdf(make_pdf(["Hello there."]), layout)).parser == "pdfium"


def test_a_model_downloaded_after_a_first_look_is_loaded(tmp_path: Path) -> None:
    assert layout_module.load(tmp_path) is None
    (tmp_path / layout_module.MODEL_FILE).write_bytes(b"not a model")
    with pytest.raises(Exception, match=r"(?i)protobuf|invalid|load"):
        layout_module.load(tmp_path)

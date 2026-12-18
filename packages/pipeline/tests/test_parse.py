from pathlib import Path
from typing import cast

import pytest

from papergraph import DocModel
from paprish_pipeline import parse
from paprish_pipeline.parse import layout as layout_module
from paprish_pipeline.parse import parse_pdf
from paprish_pipeline.parse.layout import Layout
from paprish_pipeline.parse.pdf import PdfError, page_info, pdf_meta
from paprish_pipeline.testing import make_pdf, small_doc


def test_pdf_metadata_and_bad_files() -> None:
    pdf = make_pdf(["Hello."])
    assert (pdf_meta(pdf).title, pdf_meta(pdf).authors) == ("Tiny", ["Ada Lovelace", "Grace Hopper"])
    assert [(p.n, p.width, p.height) for p in page_info(pdf)] == [(1, 612, 792)]
    for bad in (b"hello", b"%PDF-1.4 truncated"):
        with pytest.raises(PdfError):
            page_info(bad)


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

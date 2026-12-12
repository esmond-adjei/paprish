from pathlib import Path

import pytest

from paprish_pipeline.sources.zotero import ZoteroError, read_library
from paprish_pipeline.testing import make_pdf, make_zotero

PDF = make_pdf(["Hello."])


def test_reads_items_collections_tags_and_highlights(tmp_path: Path) -> None:
    folder = make_zotero(
        tmp_path / "Zotero",
        [
            {
                "title": "Attention",
                "date": "2017-06-12",
                "venue": "NeurIPS",
                "abstract": "  The dominant\n models. ",
                "url": "https://arxiv.org/abs/1706.03762v7",
                "authors": ["Ashish Vaswani", "Noam Shazeer"],
                "tags": ["transformers"],
                "collection": "Reading",
                "pdf": PDF,
                "annotations": [
                    {"text": "Hello", "comment": "nice", "position": {"pageIndex": 0, "rects": [[1, 2, 3, 4]]}},
                    {"type": 4, "position": {"pageIndex": 0, "paths": []}},
                ],
            },
            {"title": "No file", "doi": "10.48550/arXiv.2101.00001"},
            {"title": "Gone", "pdf": PDF, "trashed": True},
        ],
    )
    collections, items = read_library(folder)
    assert [(c.name, c.items, c.with_pdf) for c in collections] == [("Reading", 1, 1)]
    assert [i.title for i in items] == ["Attention", "No file"]
    first, second = items
    assert (first.year, first.venue, first.arxiv_id, first.tags) == (2017, "NeurIPS", "1706.03762v7", ["transformers"])
    assert first.authors == ["Ashish Vaswani", "Noam Shazeer"]
    assert (first.abstract, second.abstract) == ("The dominant models.", None)
    assert first.pdf is not None
    assert first.pdf.read_bytes() == PDF
    assert [(a.kind, a.text, a.comment, a.rects) for a in first.annotations] == [
        ("highlight", "Hello", "nice", [(1.0, 2.0, 3.0, 4.0)])
    ]
    assert (second.pdf, second.arxiv_id) == (None, "2101.00001")


def test_missing_library_says_where_it_looked(tmp_path: Path) -> None:
    with pytest.raises(ZoteroError, match="no Zotero library"):
        read_library(tmp_path)

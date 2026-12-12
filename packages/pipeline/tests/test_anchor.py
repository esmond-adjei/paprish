import json
from pathlib import Path

from papergraph import PaperGraph
from paprish_pipeline.extract.anchor import DocIndex, anchor_graph, normalize
from paprish_pipeline.testing import small_doc

FIXTURE = Path(__file__).resolve().parents[3] / "fixtures" / "sample-papergraph.v2.json"


def test_normalize_evens_out_typography() -> None:
    assert normalize("The \u201cbig\u201d  e\ufb03cient \u2013 one .") == 'the "big" efficient - one.'


def test_exact_quote_spanning_two_sentences() -> None:
    hit = DocIndex(small_doc()).find("sorts 40K items in 2.5 seconds. It needs twice the memory")
    assert hit is not None
    assert (hit.sentence_ids, hit.page, hit.section, hit.score) == (["s0005", "s0006"], 2, "Results", 1.0)
    assert len(hit.bboxes) == 2


def test_fuzzy_quote_and_wrong_page_hint() -> None:
    hit = DocIndex(small_doc()).find("It needs twice the memry of the baseline", page_hint=1)
    assert hit is not None
    assert hit.sentence_ids == ["s0006"]
    assert 0.85 <= hit.score < 1


def test_absent_or_tiny_quotes_are_not_found() -> None:
    index = DocIndex(small_doc())
    assert index.find("Penguins are excellent swimmers in cold water") is None
    assert index.find("We") is None


def test_anchor_graph_marks_quotes_it_cannot_place() -> None:
    graph = PaperGraph.model_validate(json.loads(FIXTURE.read_text(encoding="utf-8")))
    node = next(n for n in graph.nodes if n.spans)
    node.spans = [node.spans[0].model_copy(update={"quote": "We present a small sorting method.", "page": 1})]
    node.verification.quote_match = None
    other = next(n for n in graph.nodes if n.spans and n is not node)
    other.verification.quote_match = None

    out = {n.id: n for n in anchor_graph(graph, small_doc()).nodes}
    assert out[node.id].spans[0].sentence_ids == ["s0001"]
    assert out[node.id].verification.quote_match == 1.0
    assert out[other.id].verification.quote_match == 0.0
    assert node.spans[0].sentence_ids == []

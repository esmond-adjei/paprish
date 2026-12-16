from pathlib import Path
from typing import Any

import pytest

from papergraph import EdgeType, NodeType, PaperGraph, PaperMeta, VerificationStatus
from paprish_llm import LLMError
from paprish_pipeline.extract.build import number_found, numbers_in
from paprish_pipeline.extract.cache import StageCache
from paprish_pipeline.extract.render import render_document, split_parts
from paprish_pipeline.extract.run import extract_graph
from paprish_pipeline.testing import FakeSelector, small_doc, small_paper_answers


async def _quiet(stage: str, percent: float, message: str) -> None:
    pass


async def _extract(**changes: Any) -> PaperGraph:
    selector = FakeSelector(small_paper_answers() | changes)
    return await extract_graph(small_doc(), PaperMeta(id="p", title="Small Paper"), selector, _quiet)


def test_document_lists_every_sentence_once() -> None:
    doc = small_doc()
    text = render_document(doc)
    assert all(text.count(f"[{s.id}]") == 1 for s in doc.sentences)
    assert sorted(s.id for p in split_parts(doc) for s in p.sentences) == [s.id for s in doc.sentences]


async def test_quotes_are_copied_from_the_document() -> None:
    doc = small_doc()
    graph = await _extract()
    text = {s.id: s.text for s in doc.sentences}
    spans = [s for n in graph.nodes for s in n.spans]
    assert spans
    assert all(s.quote == " ".join(text[i] for i in s.sentence_ids) and s.bboxes for s in spans)


async def test_merges_relations_and_prior_work() -> None:
    graph = await _extract()
    by_label = {n.label: n for n in graph.nodes}
    assert "Sorts quickly, again" not in by_label
    result, limit = by_label["Sorts 40,000 items in 2.5 s"], by_label["Uses twice the memory"]
    assert any(e.type == EdgeType.MITIGATES and (e.source, e.target) == (result.id, limit.id) for e in graph.edges)
    prior = [n for n in graph.nodes if n.type == NodeType.PRIOR_WORK and not n.synthetic]
    assert [(n.label, n.reference and n.reference.ref_label) for n in prior] == [("Fast sorts", "[1]")]


async def test_a_draft_comes_before_checking_and_cited_works() -> None:
    drafts: list[PaperGraph] = []

    async def keep(draft: PaperGraph) -> None:
        drafts.append(draft.model_copy(deep=True))

    selector = FakeSelector(small_paper_answers())
    final = await extract_graph(small_doc(), PaperMeta(id="p", title="Small Paper"), selector, _quiet, on_draft=keep)
    (draft,) = drafts
    assert (draft.provenance.draft, final.provenance.draft) == (True, False)
    assert not any(n.type == NodeType.PRIOR_WORK and not n.synthetic for n in draft.nodes)
    checked = (VerificationStatus.VERIFIED, VerificationStatus.PARTIAL, VerificationStatus.FAILED)
    assert not any(n.verification and n.verification.status in checked for n in draft.nodes if not n.synthetic)
    topics = {n.id: n.label for n in draft.nodes}
    assert {n.id: n.label for n in final.nodes if n.id in topics} == topics


async def test_verification_combines_rules_judge_and_numbers() -> None:
    answers = small_paper_answers()
    answers["SectionOut"]["candidates"][1]["label"] = "Uses less memory than the baseline"
    nodes = {n.label: n for n in (await _extract(**answers)).nodes}
    assert nodes["Sorts 40,000 items in 2.5 s"].verification.status == VerificationStatus.VERIFIED
    assert nodes["Uses less memory than the baseline"].verification.status == VerificationStatus.FAILED

    answers = small_paper_answers()
    answers["SectionOut"]["candidates"][0]["metrics"][0]["value"] = 99
    wrong = {n.label: n for n in (await _extract(**answers)).nodes}["Sorts 40,000 items in 2.5 s"]
    assert wrong.verification.status == VerificationStatus.PARTIAL
    assert wrong.verification.numbers_checked is False


async def test_survives_a_bad_plan_and_failed_passes() -> None:
    answers = small_paper_answers()
    answers["SynthesisOut"] |= {
        "placements": [
            {"id": "c1", "parent": "c2", "importance": 0.9},
            {"id": "c2", "parent": "c1", "importance": 0.9},
            {"id": "c77", "parent": "nowhere", "importance": 0.9},
        ],
        "merges": [],
        "gist": {"label": "Gist", "summary": "", "sentence_ids": ["s9999"]},
    }
    answers["SynthesisOut"]["branches"]["results"] = " "
    graph = await _extract(**(answers | {"VerifyOut": LLMError("no")}))
    assert {"Sorts 40,000 items in 2.5 s", "Uses twice the memory"} <= {n.label for n in graph.nodes}
    assert next(n for n in graph.nodes if n.id == "r1").label == "Results"
    assert all(
        n.verification.status == VerificationStatus.UNVERIFIED
        for n in graph.nodes
        if not n.synthetic and n.type != NodeType.PRIOR_WORK
    )


async def test_entailment_settles_points_so_the_judge_sees_only_the_rest() -> None:
    answers = small_paper_answers()
    answers["SectionOut"]["candidates"][1]["label"] = "Takes more space than the baseline"
    judged: list[str] = []

    def judge(request: Any) -> dict[str, Any]:
        judged.append(request.instructions)
        return {"items": []}

    def entail(pairs: list[tuple[str, str]]) -> list[tuple[float, float]]:
        sure = {"Takes more space than the baseline", "Sorts 40,000 items in 2.5 s"}
        return [(0.9, 0.0) if hypothesis in sure else (0.1, 0.0) for _, hypothesis in pairs]

    selector = FakeSelector(answers | {"VerifyOut": judge})
    graph = await extract_graph(small_doc(), PaperMeta(id="p", title="Small Paper"), selector, _quiet, entail)
    nodes = {n.label: n for n in graph.nodes}
    assert nodes["Takes more space than the baseline"].verification.support == 0.9
    assert nodes["Sorts 40,000 items in 2.5 s"].verification.status == VerificationStatus.VERIFIED
    assert all("Takes more space" not in text and "Sorts 40,000" not in text for text in judged)
    gist = next(n for n in graph.nodes if n.type == NodeType.GIST)
    assert gist.verification.note == "Not clearly stated in the cited text"


async def test_cited_works_are_judged_by_rules_when_the_model_fails() -> None:
    graph = await _extract(ReferencesOut=LLMError("no"))
    prior = [n for n in graph.nodes if n.type == NodeType.PRIOR_WORK and not n.synthetic]
    assert [(n.label, n.summary) for n in prior] == [
        ("Fast sorts", "Background the paper cites. Cited once, in the introduction.")
    ]


async def test_a_rebuild_reuses_every_stage_whose_input_did_not_change(tmp_path: Path) -> None:
    asked: list[str] = []

    def counting(name: str, answer: Any) -> Any:
        def reply(request: Any) -> Any:
            asked.append(name)
            return answer(request) if callable(answer) else answer

        return reply

    answers = {k: counting(k, v) for k, v in small_paper_answers().items()}
    cache = StageCache(tmp_path)
    meta = PaperMeta(id="p", title="Small Paper")
    first = await extract_graph(small_doc(), meta, FakeSelector(answers), _quiet, cache=cache)
    calls = len(asked)
    assert calls > 0
    again = await extract_graph(small_doc(), meta, FakeSelector(answers), _quiet, cache=cache)
    assert len(asked) == calls
    assert [n.label for n in again.nodes] == [n.label for n in first.nodes]

    doc = small_doc()
    doc.title = "Another title"
    await extract_graph(doc, meta, FakeSelector(answers), _quiet, cache=cache)
    assert len(asked) > calls


async def test_nothing_extracted_is_an_error() -> None:
    with pytest.raises(LLMError, match="found nothing"):
        await _extract(SectionOut={"candidates": []})


async def test_a_model_that_never_answers_is_named_as_the_problem() -> None:
    with pytest.raises(LLMError, match=r"did not answer.*refused"):
        await _extract(SectionOut=LLMError("connection refused"))


@pytest.mark.parametrize(
    ("value", "text", "found"),
    [
        (40000, "40K tokens", True),
        (4500000, "4.5M pairs", True),
        (0.284, "28.4 BLEU", True),
        (1000, "1,000 steps", True),
        (41.8, "28.4 BLEU", False),
        (2.45, "latency down up to 2.45x", True),
        (83, "about 83µW for the tree", True),
        (-20, "at \u221220 °C", True),
        (-20, "a 20% drop", True),
        (10, "over ten matched runs", True),
        (0.001, "a rate of 1e-3", True),
        (50, "ResNet-50 backbone", True),
        (3, "version v1.2.3", False),
    ],
)
def test_numbers_written_differently(value: float, text: str, found: bool) -> None:
    assert number_found(value, numbers_in(text, words=True)) is found


async def test_the_shortlist_mode_still_builds_a_map() -> None:
    selector = FakeSelector(small_paper_answers())
    graph = await extract_graph(small_doc(), PaperMeta(id="p", title="Small Paper"), selector, _quiet, shortlist=True)
    assert any(n.type == NodeType.RESULT for n in graph.nodes)

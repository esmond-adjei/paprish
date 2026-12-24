import asyncio
from pathlib import Path
from typing import Any

import pytest

from papergraph import EdgeType, NodeType, PaperGraph, PaperMeta, VerificationStatus, compute_depths
from paprish_llm import LLMError
from paprish_pipeline.extract import run
from paprish_pipeline.extract.build import number_found, numbers_in
from paprish_pipeline.extract.cache import StageCache
from paprish_pipeline.extract.render import render_document, split_parts
from paprish_pipeline.extract.run import extract_graph, race
from paprish_pipeline.testing import FakeSelector, small_doc, small_paper_answers, text_doc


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


def test_lettered_subsections_stay_with_their_own_section() -> None:
    heads = [("I", 1), ("II", 1), ("A", 2), ("III", 1), ("A", 2), ("B", 2)]
    doc = text_doc([(f"Head {k}", [f"Sentence {k} says {'much ' * 200}."]) for k in range(len(heads))])
    for section, (n, level) in zip(doc.sections, heads, strict=True):
        section.n, section.level = n, level
    assert [[s.section for s in p.sentences] for p in split_parts(doc)] == [
        ["Head 0"],
        ["Head 1", "Head 2"],
        ["Head 3", "Head 4", "Head 5"],
    ]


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
    answers["SynthesisOut"]["topics"] = [{"id": "t1", "label": " "}]
    graph = await _extract(**(answers | {"VerifyOut": LLMError("no")}))
    assert {"Sorts 40,000 items in 2.5 s", "Uses twice the memory"} <= {n.label for n in graph.nodes}
    assert all(
        n.verification.status == VerificationStatus.UNVERIFIED
        for n in graph.nodes
        if not n.synthetic and n.type != NodeType.PRIOR_WORK
    )


def _point(n: int, kind: str = "claim") -> dict[str, Any]:
    return {"type": kind, "label": f"Point {n}", "summary": "", "sentence_ids": ["s0005"], "importance": 0.6}


def _tree(graph: PaperGraph) -> dict[str, list[str]]:
    """Labels under each label, without the question and cited works."""
    names = {n.id: n.label for n in graph.nodes if n.type != NodeType.PRIOR_WORK}
    out: dict[str, list[str]] = {}
    for e in graph.edges:
        if e.type == EdgeType.CONTAINS and e.target in names and e.target != "q1":
            out.setdefault(names[e.source], []).append(names[e.target])
    return out


async def _shape(points: int, topics: list[dict[str, str]], parents: dict[int, str], **more: Any) -> PaperGraph:
    plan = small_paper_answers()["SynthesisOut"] | {
        "topics": topics,
        "placements": [{"id": f"c{n:02d}", "parent": p, "importance": 0.6} for n, p in parents.items()],
        "merges": [],
        "relations": [],
    }
    sections = iter(
        [{"candidates": [_point(n) for n in range(1 + i, min(points, i + 14) + 1)]} for i in range(0, points, 14)]
    )
    return await _extract(SectionOut=lambda _: next(sections, {"candidates": []}), SynthesisOut=plan, **more)


async def test_the_map_takes_the_shape_the_plan_gives_it() -> None:
    topics = [
        {"id": "t1", "label": "Speed"},
        {"id": "t2", "label": "On one machine", "parent": "t1"},
        {"id": "t3", "label": "Alone"},
        {"id": "t4", "label": "Empty"},
    ]
    graph = await _shape(5, topics, {1: "t1", 2: "t2", 3: "t2", 4: "t3", 5: "c2"})
    # A topic with one point gives way to the point, and an empty one goes.
    assert _tree(graph) == {
        "A faster sort": ["Speed", "Point 4"],
        "Speed": ["On one machine", "Point 1"],
        "On one machine": ["Point 2", "Point 3"],
        "Point 2": ["Point 5"],
    }


async def test_a_map_never_goes_below_five_levels() -> None:
    graph = await _shape(8, [{"id": "t1", "label": "Deep"}], {1: "t1", 8: "t1"} | {n: f"c{n - 1}" for n in range(2, 8)})
    assert max(compute_depths(graph).values()) == 4
    assert {f"Point {n}" for n in range(1, 9)} <= {n.label for n in graph.nodes}


async def test_a_crowded_topic_is_split_into_named_groups() -> None:
    asked: list[str] = []

    def group(request: Any) -> dict[str, Any]:
        asked.append(request.instructions)
        return {
            "groups": [
                {"label": "First half", "members": ["c1", "c02", "c03", "c04", "c05"]},
                {"label": "Second half", "members": ["c05", "c06", "c07", "c08", "c99"]},
                {"label": "One only", "members": ["c09"]},
            ]
        }

    topics = [{"id": "t1", "label": "Everything"}, {"id": "t2", "label": "Rest"}]
    parents = {n: "t1" for n in range(1, 11)} | {11: "t2", 12: "t2"}
    tree = _tree(await _shape(12, topics, parents, GroupsOut=group))
    assert len(asked) == 1
    assert "Topic: Everything" in asked[0]
    assert tree["Everything"] == ["Point 9", "Point 10", "First half", "Second half"]
    assert tree["First half"] == [f"Point {n}" for n in range(1, 6)]
    assert tree["Second half"] == ["Point 6", "Point 7", "Point 8"]

    whole = _tree(await _shape(12, topics, parents, GroupsOut=LLMError("no")))
    assert len(whole["Everything"]) == 10


async def test_one_topic_holding_everything_gives_way_to_branches() -> None:
    topics = [{"id": "t1", "label": "The paper"}]
    halves = {
        "groups": [
            {"label": "Early", "members": [f"c{n:02d}" for n in range(1, 8)]},
            {"label": "Late", "members": [f"c{n:02d}" for n in range(8, 15)]},
        ]
    }
    tree = _tree(await _shape(14, topics, {1: "t1"}, GroupsOut=halves))
    assert tree["A faster sort"] == ["Early", "Late"]

    by_type = await _extract(
        SectionOut={"candidates": [_point(n, "claim" if n < 8 else "result") for n in range(1, 15)]},
        SynthesisOut=small_paper_answers()["SynthesisOut"] | {"topics": [], "placements": [], "merges": []},
        GroupsOut=LLMError("no"),
    )
    assert {"Claims", "Results"} <= set(_tree(by_type)["A faster sort"])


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


async def test_a_cited_work_judged_twice_is_on_the_map_once() -> None:
    answers = small_paper_answers()
    answers["ReferencesOut"]["references"] *= 2
    graph = await _extract(**answers)
    assert len([n for n in graph.nodes if n.type == NodeType.PRIOR_WORK and not n.synthetic]) == 1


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


async def test_a_fresh_build_asks_again_and_keeps_the_new_answers(tmp_path: Path) -> None:
    cache = StageCache(tmp_path)
    meta = PaperMeta(id="p", title="Small Paper")
    answers = small_paper_answers()
    await extract_graph(small_doc(), meta, FakeSelector(answers), _quiet, cache=cache)
    answers["SynthesisOut"]["gist"]["label"] = "A newer map"
    kept = await extract_graph(small_doc(), meta, FakeSelector(answers), _quiet, cache=cache)
    fresh = await extract_graph(small_doc(), meta, FakeSelector(answers), _quiet, cache=cache, fresh=True)
    resumed = await extract_graph(small_doc(), meta, FakeSelector({}), _quiet, cache=cache)
    labels = [g.nodes[0].label for g in (kept, fresh, resumed)]
    assert labels[0] != "A newer map"
    assert labels[1:] == ["A newer map"] * 2


async def test_answers_from_the_cache_do_not_make_the_rest_look_slow(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(run, "SLOW_FLOOR", 0.02)
    monkeypatch.setattr(run.race, "__defaults__", (0.01,))
    doc = text_doc([(f"{n} Part {n}", [f"Sentence {n} says {'much ' * 200}."]) for n in range(1, 7)])
    parts = split_parts(doc)
    asked: list[str] = []

    class Slow(FakeSelector):
        async def structured(self, request: Any, spec: Any) -> Any:
            asked.append(request.instructions)
            await asyncio.sleep(0.2)
            return await super().structured(request, spec)

    def extraction() -> run.Extraction:
        meta = PaperMeta(id="p", title="Small Paper")
        selector = Slow({"SectionOut": {"candidates": [_point(1)]}})
        return run.Extraction(doc, meta, selector, _quiet, concurrency=6, cache=StageCache(tmp_path))

    await extraction().section_pass(parts[:4])
    await extraction().section_pass(parts)
    assert len(asked) == len(parts) == 6


async def test_a_pdf_without_text_says_so() -> None:
    doc = text_doc([("Page 1", [])])
    with pytest.raises(LLMError, match="no text to read"):
        await extract_graph(doc, PaperMeta(id="p", title="Scan"), FakeSelector({}), _quiet)


async def test_nothing_extracted_is_an_error() -> None:
    with pytest.raises(LLMError, match="found nothing"):
        await _extract(SectionOut={"candidates": []})


async def test_a_model_that_never_answers_is_named_as_the_problem() -> None:
    with pytest.raises(LLMError, match=r"didn't answer.*refused"):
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
        (1e-4, "a rate of 10\u22124 for all runs", True),
        (3e-4, "a rate of 3 \u00d7 10\u22124", True),
        (1.5e6, "1.5 \u00d7 106 images", True),
        (1e5, "10^{5} steps", True),
        (1e5, "10\u2075 steps", True),
        (1e6, "seed 106", False),
        (25, "twenty-five tasks", True),
        (1200, "one thousand two hundred runs", True),
        (64, "a batch of sixty four", True),
        (5, "id 5e999", False),
        (3, "version v1.2.3", False),
    ],
)
def test_numbers_written_differently(value: float, text: str, found: bool) -> None:
    assert number_found(value, numbers_in(text, words=True)) is found


async def test_the_shortlist_mode_still_builds_a_map() -> None:
    selector = FakeSelector(small_paper_answers())
    graph = await extract_graph(small_doc(), PaperMeta(id="p", title="Small Paper"), selector, _quiet, shortlist=True)
    assert any(n.type == NodeType.RESULT for n in graph.nodes)


async def test_a_slow_answer_is_asked_for_again_and_the_first_answer_wins() -> None:
    asked: list[int] = []

    async def ask() -> str:
        asked.append(len(asked))
        await asyncio.sleep(10 if len(asked) == 1 else 0)
        return f"answer {len(asked)}"

    assert await race(ask, lambda: 0.01, recheck=0.01) == "answer 2"
    assert len(asked) == 2

    async def quick() -> str:
        return "quick"

    assert await race(quick, lambda: None) == "quick"


async def test_a_failed_second_ask_still_waits_for_the_first() -> None:
    calls = 0

    async def ask() -> str:
        nonlocal calls
        calls += 1
        if calls == 2:
            raise LLMError("down")
        await asyncio.sleep(0.05)
        return "first"

    assert await race(ask, lambda: 0.01, recheck=0.01) == "first"


async def test_a_merge_lumping_many_points_together_is_ignored() -> None:
    plan = small_paper_answers()["SynthesisOut"] | {
        "topics": [{"id": "t1", "label": "Everything"}],
        "placements": [{"id": f"c{n:02d}", "parent": "t1", "importance": 0.6} for n in range(1, 13)],
        "merges": [{"keep": "c01", "drop": [f"c{n:02d}" for n in range(2, 12)]}, {"keep": "c01", "drop": ["c12"]}],
        "relations": [],
    }
    points = {"candidates": [_point(n) for n in range(1, 13)]}
    sections = iter([points])
    graph = await _extract(SectionOut=lambda _: next(sections, {"candidates": []}), SynthesisOut=plan)
    labels = {n.label for n in graph.nodes}
    assert {f"Point {n}" for n in range(1, 12)} <= labels
    assert "Point 12" not in labels


async def test_a_plan_that_places_almost_nothing_is_asked_for_again() -> None:
    answers = small_paper_answers()
    good = answers["SynthesisOut"]
    plans = iter([good | {"placements": []}, good])
    asked: list[str] = []

    def plan(request: Any) -> dict[str, Any]:
        asked.append(request.instructions)
        return next(plans)

    graph = await _extract(SynthesisOut=plan)
    assert len(asked) == 2
    assert "Place every candidate" in asked[1]
    assert "Sorts 40,000 items in 2.5 s" in {n.label for n in graph.nodes}

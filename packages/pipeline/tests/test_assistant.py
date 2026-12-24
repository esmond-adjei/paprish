from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any

import pytest

from papergraph import (
    DocModel,
    Edge,
    EdgeType,
    Node,
    NodeType,
    PaperGraph,
    PaperMeta,
    PaperRecord,
    Provenance,
    SourceSpan,
)
from paprish_llm import Step, Thought, ToolCall, ToolRequest, ToolsUnsupportedError
from paprish_pipeline import assistant
from paprish_pipeline.library import Paper
from paprish_pipeline.sources.discover import Found
from paprish_pipeline.testing import small_doc

NOW = datetime(2026, 12, 15, tzinfo=UTC)


def record(pid: str, title: str, **kw: Any) -> PaperRecord:
    base: dict[str, Any] = {"source": "upload", "status": "ready", "has_document": True, "created_at": NOW}
    return PaperRecord(id=pid, title=title, updated_at=NOW, **(base | kw))


def graph(doc: DocModel) -> PaperGraph:
    fast = next(s for s in doc.sentences if "40K" in s.text)
    span = SourceSpan(quote=fast.text, page=fast.page, sentence_ids=[fast.id])
    nodes = [
        Node(id="g", type=NodeType.GIST, label="A faster sort", summary="Sorts fast.", importance=1, spans=[span]),
        Node(id="r", type=NodeType.RESULT, label="40K items in 2.5 s", importance=0.9, spans=[span]),
    ]
    meta = PaperMeta(id="aaa", title="A faster sort")
    edges = [Edge(id="e", source="g", target="r", type=EdgeType.CONTAINS)]
    return PaperGraph(paper=meta, root_id="g", nodes=nodes, edges=edges, provenance=Provenance(pipeline_version="t"))


def shelf() -> assistant.Shelf:
    docs = {"aaa": small_doc(), "bbb": small_doc()}
    papers = [
        record("aaa", "A faster sort", year=2024, collections=["Sorting"], graph_version=1, tags=["fast"]),
        record("bbb", "Heaps revisited", collections=["Sorting / Heaps"]),
        record("ccc", "Unread", has_document=False),
    ]

    async def document(pid: str) -> DocModel | None:
        return docs.get(pid)

    async def get_graph(pid: str) -> PaperGraph | None:
        return graph(docs["aaa"]) if pid == "aaa" else None

    async def nearest(papers: list[Paper], query: str) -> list[tuple[str, str]] | None:
        return None

    return assistant.Shelf(assistant.Source(papers, document, get_graph, nearest))


class FakeModel:
    """Plays back steps: each is (text, [(tool, arguments)])."""

    def __init__(self, script: list[tuple[str, list[tuple[str, dict[str, Any] | None]]]]) -> None:
        self.script = script
        self.requests: list[ToolRequest] = []

    async def step(self, request: ToolRequest, spec: Any) -> AsyncIterator[str | Thought | Step]:
        self.requests.append(request)
        text, calls = self.script[len(self.requests) - 1]
        yield Thought("thinking")
        yield text
        made = tuple(ToolCall(f"c{len(self.requests)}{i}", n, a, raw="{oops") for i, (n, a) in enumerate(calls))
        yield Step(text, made, replay={"n": len(self.requests)})


class Selector:
    def __init__(self, model: Any) -> None:
        self.model = model

    def for_stage(self, stage: Any) -> tuple[Any, Any]:
        from paprish_llm import ModelRef, Stage, StageSpec

        return self.model, StageSpec(Stage.CHAT, ModelRef.parse("fake:m"), "low", 100)


async def run(model: Any, s: assistant.Shelf | None = None) -> tuple[list[Any], assistant.Shelf]:
    s = s or shelf()
    events = [e async for e in assistant.answer("How fast is the sort?", [], s, Selector(model))]  # type: ignore[arg-type]
    return events, s


async def test_the_model_searches_then_answers_with_checked_citations() -> None:
    model = FakeModel(
        [
            ("Let me look.", [("search_passages", {"query": "items sorted seconds"})]),
            ("It sorts 40K items in 2.5 seconds [1:s0005], but not [1:s0999, 7:s0005].", []),
        ]
    )
    events, s = await run(model)
    using, used = [e for e in events if isinstance(e, assistant.Using | assistant.Used)]
    assert using == assistant.Using(0, 'Searched the papers for "items sorted seconds"')
    assert isinstance(used, assistant.Used)
    assert used.result.endswith("papers")
    assert not used.error
    done = events[-1]
    assert isinstance(done, assistant.Done)
    assert done.text == "It sorts 40K items in 2.5 seconds [aaa:s0005], but not."
    assert done.model == "fake:m"
    assert [c.quote for c in s.citations(done.text)] == ["Our method sorts 40K items in 2.5 seconds."]

    step, results = model.requests[1].steps[0]
    assert step.replay == {"n": 1}
    assert "[1:s0005] Our method sorts 40K items in 2.5 seconds." in results[0].content
    assert [t.name for t in model.requests[0].tools] == [t.name for t in assistant.TOOLS]


async def test_list_overview_and_read_use_the_numbers_the_list_gave() -> None:
    s = shelf()
    listed = s.list_papers("", "Sorting")
    assert listed.content.splitlines() == [
        "1. A faster sort. 2024. folders: Sorting. tags: fast. map ready.",
        "2. Heaps revisited. folders: Sorting / Heaps. no map yet.",
    ]
    assert s.list_papers("heaps", "").content.startswith("2. Heaps revisited")
    assert s.list_papers("nothing like this", "").content == "No paper matches."

    overview = await s.overview(1)
    assert "Gist: Sorts fast." in overview.content
    assert "- result: 40K items in 2.5 s. [1:s0005]" in overview.content
    assert ("aaa", "s0005") in s.shown
    assert (await s.overview(2)).content.endswith("This paper has no map yet.")
    assert (await s.overview(9)).error

    read = await s.read(2, ["s0005"])
    assert read.content.splitlines()[0] == "PAPER 2: Heaps revisited"
    assert ("bbb", "s0005") in s.shown
    assert read.result == "3 sentences"
    assert (await s.read(2, ["s9999"])).error


async def test_bad_arguments_and_unknown_tools_go_back_to_the_model_as_errors() -> None:
    model = FakeModel([("", [("read_sentences", None), ("delete_everything", {})]), ("Sorry.", [])])
    events, _ = await run(model)
    used = [e for e in events if isinstance(e, assistant.Used)]
    assert [u.error for u in used] == [True, True]
    results = model.requests[1].steps[0][1]
    assert results[0].content == '{"INVALID_JSON": "{oops"}'
    assert results[1].content == "There is no tool named delete_everything."


@pytest.mark.parametrize(
    ("tool", "arguments", "result"),
    [
        ("read_sentences", {"paper": "1", "sentences": ["[1:s0005]"]}, "3 sentences"),
        ("read_sentences", {"paper": 1, "sentences": '["S0005"]'}, "3 sentences"),
        ("read_sentences", {"paper": 1, "sentences": 5}, "No such sentences"),
        ("read_sentences", {"paper": [1], "sentences": ["s0005"]}, "No text"),
        ("propose_changes", {"changes": '[{"paper": "1", "action": "add_tag", "value": "x"}]'}, "1 change"),
        ("propose_changes", {"changes": "tag them all"}, "0 changes"),
        ("suggest_papers", {"papers": 3}, "0 papers"),
    ],
)
async def test_arguments_in_nearly_the_right_shape_are_read(tool: str, arguments: dict[str, Any], result: str) -> None:
    s = shelf()
    s.list_papers("", "")
    call = ToolCall("c", tool, arguments)
    assert s.label(call)
    outcome = await s.run(call)
    assert outcome.result == result
    assert outcome.content


async def test_the_model_is_told_to_answer_before_the_step_cap() -> None:
    script: list[Any] = [("", [("list_papers", {})])] * assistant.MAX_STEPS
    model = FakeModel(script)
    events, _ = await run(model)
    assert len(model.requests) == assistant.MAX_STEPS
    last_results = model.requests[-1].steps[-1][1]
    assert last_results[0].content.endswith("Answer now from what you have.")
    assert isinstance(events[-1], assistant.Done)


async def test_a_model_without_tools_is_refused() -> None:
    with pytest.raises(ToolsUnsupportedError):
        await run(object())


def test_changes_are_only_proposed_and_bad_ones_refused() -> None:
    s = shelf()
    s.list_papers("", "")
    made = s.propose(
        [
            {"paper": 2, "action": "move_to_folder", "value": " Robotics /Arms "},
            {"paper": 1, "action": "add_tag", "value": "to read"},
            {"paper": 1, "action": "add_tag", "value": "to read"},
            {"paper": 1, "action": "remove_tag", "value": "slow"},
            {"paper": 1, "action": "delete_paper", "value": "x"},
            {"paper": 9, "action": "add_tag", "value": "x"},
            "not a change",
        ]
    )
    assert [(c.paper_id, c.action, c.value) for c in s.proposed] == [
        ("bbb", "move_to_folder", "Robotics / Arms"),
        ("aaa", "add_tag", "to read"),
    ]
    assert made.result == "2 changes"
    assert 'Proposed: Move "Heaps revisited" to Robotics / Arms.' in made.content
    assert made.content.count("Refused") == 4
    assert "it has no such tag" in made.content
    assert s.propose([{"paper": 9, "action": "add_tag", "value": "x"}]).error
    assert s.list_papers("", "").content.startswith("1. A faster sort")


async def test_found_papers_are_numbered_marked_when_held_and_suggested_as_cards() -> None:
    s = shelf()
    looked: list[str] = []

    async def discover(query: str) -> list[Found]:
        looked.append(query)
        return [
            Found("Heaps Revisited", ["Ada"], 2020, "Old heaps.", arxiv_id="2001.00001", source="arXiv"),
            Found("Radix sorting at scale", ["Bo", "Cy"], 2025, "Fast radix.", cited_by=12, source="OpenAlex"),
        ]

    s.source.discover = discover
    found = await s.run(ToolCall("c", "find_papers", {"query": "radix sort"}))
    assert looked == ["radix sort"]
    assert "C1. Heaps Revisited" in found.content
    assert "already in the library as paper 1" in found.content
    assert "C2. Radix sorting at scale. 2025. Bo, Cy. cited by 12. not on arXiv." in found.content

    made = await s.run(
        ToolCall(
            "d", "suggest_papers", {"papers": [{"candidate": "C2", "why": "It scales radix"}, {"candidate": "C9"}]}
        )
    )
    assert "Suggested: Radix sorting at scale." in made.content
    assert "no such candidate" in made.content
    assert [(x.title, x.why, x.paper_id) for x in s.suggested] == [("Radix sorting at scale", "It scales radix", None)]

    await s.run(ToolCall("e", "suggest_papers", {"papers": [{"candidate": "1", "why": "Have it"}]}))
    assert s.suggested[-1].paper_id == "bbb"


async def test_finding_papers_says_when_it_cannot() -> None:
    s = shelf()
    off = await s.run(ToolCall("c", "find_papers", {"query": "x"}))
    assert off.error

    async def broken(query: str) -> list[Found]:
        raise RuntimeError("offline")

    s.source.discover = broken
    failed = await s.run(ToolCall("c", "find_papers", {"query": "x"}))
    assert failed.error
    assert "offline" in failed.content

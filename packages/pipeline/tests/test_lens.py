import json
from pathlib import Path
from typing import Any

import pytest

from papergraph import PaperGraph
from paprish_llm import LLMTruncatedError
from paprish_pipeline.lens import BATCH, SMALL_BATCH, reword
from paprish_pipeline.testing import FakeSelector

GRAPH = PaperGraph.model_validate(
    json.loads((Path(__file__).parents[3] / "fixtures" / "sample-papergraph.v2.json").read_text())
)


async def test_every_topic_is_reworded_once_and_strays_are_dropped() -> None:
    asked: list[str] = []

    def reply(request: Any) -> dict[str, Any]:
        asked.append(request.instructions)
        ids = [
            line.split(" | ")[0].removeprefix("- id: ")
            for line in request.instructions.splitlines()
            if line.startswith("- id: ")
        ]
        topics = [{"node_id": i, "label": f"  plain   {i} ", "summary": None} for i in ids]
        return {"topics": [*topics, topics[0], {"node_id": "made-up", "label": "x"}, {"node_id": ids[1], "label": " "}]}

    lens = await reword(GRAPH, 3, "expert", FakeSelector({"LensOut": reply}))
    assert "expert" in asked[0]
    real = [n.id for n in GRAPH.nodes if not n.synthetic]
    assert len(asked) == -(-len(real) // BATCH)
    assert lens.version == 3
    assert {t.node_id for t in lens.topics} <= set(real)
    assert len({t.node_id for t in lens.topics}) == len(lens.topics)
    first = next(t for t in lens.topics if t.node_id == real[0])
    assert first.label == f"plain {real[0]}"


@pytest.mark.parametrize(("fails", "works"), [(1, True), (99, False)])
async def test_a_batch_too_large_for_the_model_is_tried_in_parts(fails: int, works: bool) -> None:
    small = 0

    def reply(request: Any) -> dict[str, Any] | Exception:
        nonlocal small
        lines = [line for line in request.instructions.splitlines() if line.startswith("- id: ")]
        ids = [line.split(" | ")[0].removeprefix("- id: ") for line in lines]
        small += len(ids) <= SMALL_BATCH
        if len(ids) > SMALL_BATCH or small <= fails:
            return LLMTruncatedError("no room")
        return {"topics": [{"node_id": i, "label": i} for i in ids]}

    graph = GRAPH.model_copy(update={"nodes": GRAPH.nodes[:BATCH]})
    real = [n.id for n in graph.nodes if not n.synthetic]
    if works:
        lens = await reword(graph, 1, "expert", FakeSelector({"LensOut": reply}))
        assert len(lens.topics) == len(real) - SMALL_BATCH
    else:
        with pytest.raises(LLMTruncatedError):
            await reword(graph, 1, "expert", FakeSelector({"LensOut": reply}))

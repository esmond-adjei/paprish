import json
from pathlib import Path
from typing import Any

from papergraph import PaperGraph
from paprish_pipeline.lens import BATCH, reword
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

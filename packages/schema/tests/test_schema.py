import copy
import json
from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError

from papergraph import PaperGraph, ViewState, compute_depths
from papergraph.export import SCHEMAS, render

ROOT = Path(__file__).resolve().parents[3]
FIXTURE = ROOT / "fixtures" / "sample-papergraph.v2.json"

SPAN = {"quote": "We propose the Transformer.", "page": 1}


def node(nid: str, ntype: str = "claim", **extra: Any) -> dict[str, Any]:
    return {"id": nid, "type": ntype, "label": f"node {nid}", "importance": 0.5, "spans": [SPAN], **extra}


def contains(eid: str, src: str, dst: str) -> dict[str, Any]:
    return {"id": eid, "source": src, "target": dst, "type": "contains"}


def graph(nodes: list[dict[str, Any]] | None = None, edges: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    return {
        "paper": {"id": "p1", "title": "Test paper"},
        "root_id": "g0",
        "nodes": nodes if nodes is not None else [node("g0", "gist"), node("c1"), node("c2")],
        "edges": edges if edges is not None else [contains("e1", "g0", "c1"), contains("e2", "c1", "c2")],
        "provenance": {"pipeline_version": "test"},
    }


def invalid(data: dict[str, Any], match: str) -> None:
    with pytest.raises(ValidationError, match=match):
        PaperGraph.model_validate(data)


def test_fixture_validates() -> None:
    g = PaperGraph.model_validate_json(FIXTURE.read_text(encoding="utf-8"))
    assert (len(g.nodes), len(g.edges)) == (44, 80)
    assert max(compute_depths(g).values()) == 3


def test_minimal_graph_depths() -> None:
    g = PaperGraph.model_validate(graph())
    assert compute_depths(g) == {"g0": 0, "c1": 1, "c2": 2}


def test_extra_fields_are_rejected() -> None:
    data = graph()
    data["nodes"][1]["colour"] = "red"
    invalid(data, "Extra inputs are not permitted")


def test_non_synthetic_node_needs_a_span() -> None:
    data = graph()
    data["nodes"][1]["spans"] = []
    invalid(data, "non-synthetic nodes need at least one span")


def test_synthetic_node_may_have_no_span() -> None:
    data = graph()
    data["nodes"][1] = node("c1", spans=[], synthetic=True)
    PaperGraph.model_validate(data)


def test_synthetic_node_cannot_be_verified() -> None:
    data = graph()
    data["nodes"][1] = node("c1", synthetic=True, verification={"status": "verified"})
    invalid(data, "synthetic nodes cannot be verified")


def test_prior_work_needs_reference() -> None:
    data = graph()
    data["nodes"][1] = node("c1", "prior_work")
    invalid(data, "prior_work nodes need a reference")
    data["nodes"][1]["reference"] = {"title": "Seq2seq", "year": 2014}
    PaperGraph.model_validate(data)


def test_figure_needs_artifact_kind() -> None:
    data = graph()
    data["nodes"][1] = node("c1", "figure")
    invalid(data, "figure nodes need artifact_kind")


@pytest.mark.parametrize(
    ("field", "value"),
    [("importance", 1.5), ("importance", -0.1), ("label", ""), ("label", "x" * 141)],
)
def test_node_field_bounds(field: str, value: Any) -> None:
    data = graph()
    data["nodes"][1][field] = value
    invalid(data, field)


def test_duplicate_node_ids() -> None:
    data = graph()
    data["nodes"].append(node("c1"))
    invalid(data, "duplicate node ids")


def test_duplicate_edge_ids() -> None:
    data = graph()
    data["edges"].append({"id": "e1", "source": "c2", "target": "c1", "type": "supports"})
    invalid(data, "duplicate edge ids")


def test_root_must_exist() -> None:
    data = graph()
    data["root_id"] = "missing"
    invalid(data, "root_id is not a node")


def test_edge_to_missing_node() -> None:
    data = graph()
    data["edges"].append({"id": "e9", "source": "c1", "target": "ghost", "type": "supports"})
    invalid(data, "points at a missing node")


def test_self_loop() -> None:
    data = graph()
    data["edges"].append({"id": "e9", "source": "c1", "target": "c1", "type": "supports"})
    invalid(data, "self loop")


def test_root_cannot_have_parent() -> None:
    data = graph()
    data["edges"].append(contains("e9", "c2", "g0"))
    invalid(data, "root cannot have a contains parent")


def test_node_needs_exactly_one_parent() -> None:
    data = graph()
    data["edges"].append(contains("e9", "g0", "c2"))
    invalid(data, "needs exactly one contains parent, has 2")
    orphan = graph(edges=[contains("e1", "g0", "c1")])
    invalid(orphan, "needs exactly one contains parent, has 0")


def test_contains_cycle_detached_from_root() -> None:
    data = graph(
        nodes=[node("g0", "gist"), node("a"), node("b")],
        edges=[contains("e1", "a", "b"), contains("e2", "b", "a")],
    )
    invalid(data, "not reachable from the root")


def test_non_contains_edges_do_not_affect_tree() -> None:
    data = graph()
    data["edges"].append({"id": "e9", "source": "c2", "target": "g0", "type": "supports"})
    PaperGraph.model_validate(data)


def test_view_state_rejects_unknown_view() -> None:
    with pytest.raises(ValidationError):
        ViewState.model_validate({"paper_id": "p1", "graph_version": 1, "view": "timeline"})


@pytest.mark.parametrize("name", sorted(SCHEMAS))
def test_committed_json_schema_is_current(name: str) -> None:
    committed = (ROOT / "packages" / "schema" / name).read_text(encoding="utf-8")
    assert committed == render(SCHEMAS[name]), "run `make gen`"


def test_fixture_round_trips() -> None:
    raw = json.loads(FIXTURE.read_text(encoding="utf-8"))
    dumped = PaperGraph.model_validate(copy.deepcopy(raw)).model_dump(mode="json")
    assert PaperGraph.model_validate(dumped) == PaperGraph.model_validate(raw)

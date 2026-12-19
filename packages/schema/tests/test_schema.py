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


def test_fixture_validates_and_round_trips() -> None:
    raw = json.loads(FIXTURE.read_text(encoding="utf-8"))
    g = PaperGraph.model_validate(copy.deepcopy(raw))
    assert (len(g.nodes), len(g.edges)) == (44, 80)
    assert max(compute_depths(g).values()) == 3
    assert PaperGraph.model_validate(g.model_dump(mode="json")) == g


def test_a_valid_graph_has_depths_from_its_root() -> None:
    g = PaperGraph.model_validate(graph())
    assert compute_depths(g) == {"g0": 0, "c1": 1, "c2": 2}


def _with(**node_fields: Any) -> dict[str, Any]:
    data = graph()
    data["nodes"][1] = node("c1", **node_fields)
    return data


def _with_edge(edge: dict[str, Any]) -> dict[str, Any]:
    data = graph()
    data["edges"].append(edge)
    return data


def _supports(src: str, dst: str) -> dict[str, Any]:
    return {"id": "e9", "source": src, "target": dst, "type": "supports"}


@pytest.mark.parametrize(
    ("data", "match"),
    [
        (_with(colour="red"), "Extra inputs are not permitted"),
        (_with(spans=[]), "non-synthetic nodes need at least one span"),
        (_with(synthetic=True, verification={"status": "verified"}), "synthetic nodes cannot be verified"),
        (_with(ntype="prior_work"), "prior_work nodes need a reference"),
        (_with(ntype="figure"), "figure nodes need artifact_kind"),
        (_with(importance=1.5), "importance"),
        (_with(importance=-0.1), "importance"),
        (_with(label=""), "label"),
        (_with(label="x" * 141), "label"),
        ({**graph(), "nodes": [*graph()["nodes"], node("c1")]}, "duplicate node ids"),
        (_with_edge({**_supports("c2", "c1"), "id": "e1"}), "duplicate edge ids"),
        ({**graph(), "root_id": "missing"}, "root_id is not a node"),
        (_with_edge(_supports("c1", "ghost")), "points at a missing node"),
        (_with_edge(_supports("c1", "c1")), "self loop"),
        (_with_edge(contains("e9", "c2", "g0")), "root cannot have a contains parent"),
        (_with_edge(contains("e9", "g0", "c2")), "needs exactly one contains parent, has 2"),
        (graph(edges=[contains("e1", "g0", "c1")]), "needs exactly one contains parent, has 0"),
        (
            graph(
                nodes=[node("g0", "gist"), node("a"), node("b")],
                edges=[contains("e1", "a", "b"), contains("e2", "b", "a")],
            ),
            "not reachable from the root",
        ),
    ],
)
def test_a_malformed_graph_is_rejected_with_its_reason(data: dict[str, Any], match: str) -> None:
    with pytest.raises(ValidationError, match=match):
        PaperGraph.model_validate(data)


@pytest.mark.parametrize(
    "data",
    [
        _with(spans=[], synthetic=True),
        _with(ntype="prior_work", reference={"title": "Seq2seq", "year": 2014}),
        _with_edge(_supports("c2", "g0")),
    ],
)
def test_synthetic_nodes_cited_prior_work_and_back_links_are_allowed(data: dict[str, Any]) -> None:
    PaperGraph.model_validate(data)


def test_view_state_rejects_unknown_view() -> None:
    with pytest.raises(ValidationError):
        ViewState.model_validate({"paper_id": "p1", "graph_version": 1, "view": "timeline"})


@pytest.mark.parametrize("name", sorted(SCHEMAS))
def test_committed_json_schema_is_current(name: str) -> None:
    committed = (ROOT / "packages" / "schema" / name).read_text(encoding="utf-8")
    assert committed == render(SCHEMAS[name]), "run `make gen`"

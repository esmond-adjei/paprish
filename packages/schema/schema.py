"""PaperGraph schema, version 2.

Single source of truth for the structured output of the paper summarizer.
The backend validates every graph with these models; the frontend gets
TypeScript types generated from the JSON Schema that these models export
(see SPEC.md, section "Schema as the contract").

Changes from the v1 draft, each one found while building the view mockups:
  1. SourceSpan stores the verbatim quote (copied by code, never written by
     the model), plus page, bounding boxes and the parser's sentence ids.
     Character offsets are optional because they shift between extractors.
  2. Grouping nodes ("Limits", "Key terms") are marked synthetic and are the
     only nodes allowed to have no source span.
  3. evidenced_by is gone: it was supports read backwards.
  4. New edge types: mitigates, departs_from, compared_with, illustrates.
  5. Prior work nodes carry a Reference with authors, year, title and venue.
  6. Results carry a list of Metric objects with unit, dataset, baseline and
     their own source span, instead of a bare dict of floats.
  7. Contributions are marked with `contribution: bool`.
  8. `depth` is no longer stored. It is derived from the contains tree, and
     each view chooses its own pivot node.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime
from enum import Enum
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

SCHEMA_VERSION = "2.0"


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class NodeType(str, Enum):
    GIST = "gist"              # one-line summary, root of the contains tree
    QUESTION = "question"      # research question or problem
    CLAIM = "claim"
    METHOD = "method"
    RESULT = "result"          # carries metrics
    LIMITATION = "limitation"
    DEFINITION = "definition"
    PRIOR_WORK = "prior_work"  # carries a Reference
    FIGURE = "figure"          # figure, table or equation; see artifact_kind


class EdgeType(str, Enum):
    CONTAINS = "contains"            # the tree: drives mind map and depth layers
    SUPPORTS = "supports"            # evidence -> claim
    CONTRADICTS = "contradicts"      # real tension between two nodes
    MITIGATES = "mitigates"          # a method or choice that softens a limitation
    BUILDS_ON = "builds_on"          # this paper's node -> prior work or earlier node
    DEPARTS_FROM = "departs_from"    # this paper's node -> prior work it replaces
    COMPARED_WITH = "compared_with"  # result -> prior work used as a baseline
    ILLUSTRATES = "illustrates"      # figure -> node it shows


class VerificationStatus(str, Enum):
    UNVERIFIED = "unverified"          # verify pass has not run
    VERIFIED = "verified"              # quote found and it supports the label
    PARTIAL = "partial"                # quote found, but part of the label (often a number) is not in it
    FAILED = "failed"                  # quote missing or does not support the label; hide by default
    NOT_APPLICABLE = "not_applicable"  # synthetic nodes


class BBox(Strict):
    """A rectangle on one PDF page, in PDF points, origin top left."""
    page: int = Field(ge=1)
    x0: float
    y0: float
    x1: float
    y1: float


class SourceSpan(Strict):
    quote: str = Field(min_length=1, description="Verbatim text from the parsed document, copied by code")
    page: int = Field(ge=1)
    section: str | None = None
    sentence_ids: list[str] = Field(default_factory=list, description="Ids from the parsed document, e.g. 's0142'")
    bboxes: list[BBox] = Field(default_factory=list, description="For highlighting in the PDF reader")
    figure_ref: str | None = Field(default=None, description="e.g. 'Table 2', 'Equation 1'")
    char_start: int | None = None
    char_end: int | None = None


class Verification(Strict):
    status: VerificationStatus = VerificationStatus.UNVERIFIED
    quote_match: float | None = Field(default=None, ge=0, le=1, description="1.0 = exact match in the parsed text")
    support: float | None = Field(default=None, ge=0, le=1, description="Judge score that the quote supports the label")
    numbers_checked: bool | None = None
    note: str | None = None


class Metric(Strict):
    name: str                                  # "BLEU"
    value: float
    unit: str | None = None                    # "BLEU points", "F1", "hours"
    dataset: str | None = None                 # "WMT 2014 English-German, newstest2014"
    higher_is_better: bool | None = None
    baseline_name: str | None = None           # "ConvS2S ensemble"
    baseline_value: float | None = None
    span: SourceSpan | None = None             # where this number appears, often a table cell


class Reference(Strict):
    title: str | None = None
    authors: list[str] = Field(default_factory=list)
    authors_display: str | None = None         # "Gehring et al."
    year: int | None = None
    venue: str | None = None
    ref_label: str | None = None               # how the paper cites it, e.g. "[9]"
    doi: str | None = None
    arxiv_id: str | None = None
    url: str | None = None
    theme: str | None = Field(default=None, description="Lane in the citation view, e.g. 'Convolutional models'")


class Node(Strict):
    id: str
    type: NodeType
    label: str = Field(min_length=1, max_length=140, description="Short text drawn on the canvas")
    summary: str | None = Field(default=None, description="One or two sentences shown when expanded")
    importance: float = Field(ge=0, le=1)
    synthetic: bool = Field(default=False, description="Grouping node made for the views; has no source")
    contribution: bool = Field(default=False, description="New in this paper")
    spans: list[SourceSpan] = Field(default_factory=list)
    verification: Verification = Field(default_factory=Verification)
    metrics: list[Metric] = Field(default_factory=list)
    attributes: dict[str, float | int | str] = Field(default_factory=dict, description="Hyperparameters and other plain facts")
    reference: Reference | None = None
    artifact_kind: Literal["figure", "table", "equation"] | None = None
    tags: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def _rules(self) -> "Node":
        if not self.synthetic and not self.spans:
            raise ValueError(f"node {self.id}: non-synthetic nodes need at least one span")
        if self.synthetic and self.verification.status not in (VerificationStatus.NOT_APPLICABLE, VerificationStatus.UNVERIFIED):
            raise ValueError(f"node {self.id}: synthetic nodes cannot be verified")
        if self.type == NodeType.PRIOR_WORK and not self.synthetic and self.reference is None:
            raise ValueError(f"node {self.id}: prior_work nodes need a reference")
        if self.type == NodeType.FIGURE and self.artifact_kind is None:
            raise ValueError(f"node {self.id}: figure nodes need artifact_kind")
        return self


class Edge(Strict):
    id: str
    source: str
    target: str
    type: EdgeType
    confidence: float = Field(default=1.0, ge=0, le=1)
    rationale: str | None = Field(default=None, description="One line on why the edge exists")
    spans: list[SourceSpan] = Field(default_factory=list, description="Text that states the relation, when there is one")


class PaperMeta(Strict):
    id: str                                    # internal id or "arxiv:1706.03762"
    title: str
    authors: list[str] = Field(default_factory=list)
    year: int | None = None
    venue: str | None = None
    arxiv_id: str | None = None
    doi: str | None = None
    pdf_sha256: str | None = None
    page_count: int | None = None


class Provenance(Strict):
    pipeline_version: str
    model: str | None = None                   # e.g. "claude-opus-5-5"
    prompt_version: str | None = None
    created_at: datetime | None = None
    hand_built: bool = False


class PaperGraph(Strict):
    schema_version: Literal["2.0"] = SCHEMA_VERSION
    profile: Literal["research_paper"] = "research_paper"  # later: contract, policy, spec, chapter
    paper: PaperMeta
    root_id: str
    nodes: list[Node]
    edges: list[Edge]
    provenance: Provenance

    @model_validator(mode="after")
    def _graph_rules(self) -> "PaperGraph":
        ids = [n.id for n in self.nodes]
        if len(ids) != len(set(ids)):
            raise ValueError("duplicate node ids")
        idset = set(ids)
        if self.root_id not in idset:
            raise ValueError("root_id is not a node")
        eids = [e.id for e in self.edges]
        if len(eids) != len(set(eids)):
            raise ValueError("duplicate edge ids")
        parents: dict[str, list[str]] = defaultdict(list)
        for e in self.edges:
            if e.source not in idset or e.target not in idset:
                raise ValueError(f"edge {e.id} points at a missing node")
            if e.source == e.target:
                raise ValueError(f"edge {e.id} is a self loop")
            if e.type == EdgeType.CONTAINS:
                parents[e.target].append(e.source)
        for nid in ids:
            p = parents.get(nid, [])
            if nid == self.root_id and p:
                raise ValueError("the root cannot have a contains parent")
            if nid != self.root_id and len(p) != 1:
                raise ValueError(f"node {nid} needs exactly one contains parent, has {len(p)}")
        depths = compute_depths(self)  # raises on cycles or unreachable nodes
        if len(depths) != len(ids):
            raise ValueError("some nodes are not reachable from the root")
        return self


def compute_depths(graph: PaperGraph) -> dict[str, int]:
    """Depth of every node in the contains tree. The root is 0."""
    children: dict[str, list[str]] = defaultdict(list)
    for e in graph.edges:
        if e.type == EdgeType.CONTAINS:
            children[e.source].append(e.target)
    depths = {graph.root_id: 0}
    stack = [graph.root_id]
    while stack:
        cur = stack.pop()
        for c in children[cur]:
            if c in depths:
                raise ValueError(f"contains cycle at {c}")
            depths[c] = depths[cur] + 1
            stack.append(c)
    return depths


class ViewState(Strict):
    """Per user, per paper, per view. Kept out of PaperGraph so regenerating a graph never loses a layout."""
    paper_id: str
    graph_version: int
    view: Literal["mind", "layers", "argument", "citations", "stack3d", "reader"]
    pivot_id: str | None = None
    positions: dict[str, tuple[float, float, float]] = Field(default_factory=dict)
    pinned: list[str] = Field(default_factory=list)
    collapsed: list[str] = Field(default_factory=list)
    camera: dict[str, float] = Field(default_factory=dict)  # x, y, z, zoom, yaw, pitch


if __name__ == "__main__":
    import json
    import sys

    if len(sys.argv) > 1:
        g = PaperGraph.model_validate_json(open(sys.argv[1], encoding="utf-8").read())
        print(f"valid: {len(g.nodes)} nodes, {len(g.edges)} edges, max depth {max(compute_depths(g).values())}")
    else:
        print(json.dumps(PaperGraph.model_json_schema(), indent=2))

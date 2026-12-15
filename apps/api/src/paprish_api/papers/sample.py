"""The Attention paper with its hand-built map, seeded when its PDF is in data/samples; the PDF is never committed."""

import hashlib
import json
from datetime import UTC, datetime
from pathlib import Path
from typing import TYPE_CHECKING

from papergraph import DocModel, PaperGraph, PaperRecord, PaperStatus, Provenance
from paprish_api.stores import Stores
from paprish_pipeline.extract.anchor import anchor_graph

if TYPE_CHECKING:
    from paprish_api.papers.library import Library

SAMPLE_ID = "sample"


def sample_graph_path() -> Path:
    return Path(__file__).resolve().parents[5] / "fixtures" / "sample-papergraph.v2.json"


async def seed_graph(stores: Stores, paper: PaperRecord, doc: DocModel) -> None:
    graph = PaperGraph.model_validate(json.loads(sample_graph_path().read_text(encoding="utf-8")))
    graph = graph.model_copy(update={"paper": graph.paper.model_copy(update={"id": paper.id})})
    anchored = anchor_graph(graph, doc)
    anchored.provenance = Provenance(
        pipeline_version=graph.provenance.pipeline_version,
        model=graph.provenance.model,
        prompt_version=graph.provenance.prompt_version,
        created_at=datetime.now(UTC),
        hand_built=True,
    )
    await stores.maps.save(paper.id, anchored, "hand-built")


async def seed_sample(library: Library, data_dir: Path) -> None:
    papers = library.stores.papers
    if await papers.get(SAMPLE_ID) or await papers.get(SAMPLE_ID, trashed=True):
        return
    pdf = data_dir / "samples" / "1706.03762v7.pdf"
    if not pdf.exists() or not sample_graph_path().exists():
        return
    graph = json.loads(sample_graph_path().read_text(encoding="utf-8"))["paper"]
    data = pdf.read_bytes()
    await library.stores.papers.create(
        paper_id=SAMPLE_ID,
        title=graph["title"],
        authors=graph.get("authors", []),
        year=graph.get("year"),
        venue=graph.get("venue"),
        arxiv_id="1706.03762v7",
        sha256=hashlib.sha256(data).hexdigest(),
        source="sample",
        status=PaperStatus.PARSING,
    )
    library.stores.papers.write_pdf(SAMPLE_ID, data)
    library.start(SAMPLE_ID)

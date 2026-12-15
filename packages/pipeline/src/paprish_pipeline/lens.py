"""Rewords a map's topics for a newcomer or an expert."""

import asyncio

from pydantic import BaseModel

from papergraph import Lens, LensKind, LensTopic, PaperGraph
from paprish_llm import ModelSelector, Stage, StructuredRequest
from paprish_pipeline.prompts import prompt

BATCH = 40
LABEL_MAX = 300
SUMMARY_MAX = 2000


class Reworded(BaseModel):
    node_id: str
    label: str
    summary: str | None = None


class LensOut(BaseModel):
    topics: list[Reworded]


def _listing(graph: PaperGraph, ids: list[str]) -> str:
    by_id = {n.id: n for n in graph.nodes}
    return "\n".join(
        f"- id: {i} | kind: {by_id[i].type.value} | name: {by_id[i].label} | summary: {by_id[i].summary or 'none'}"
        for i in ids
    )


async def reword(graph: PaperGraph, version: int, kind: LensKind, selector: ModelSelector) -> Lens:
    ids = [n.id for n in graph.nodes if not n.synthetic]
    provider, spec = selector.for_stage(Stage.TERMS)
    served = ""

    async def one(batch: list[str]) -> list[Reworded]:
        nonlocal served
        listing = _listing(graph, batch)
        result = await provider.structured(
            StructuredRequest(
                instructions=f"{prompt(f'lens_{kind}')}\n\nThe paper: {graph.paper.title}\n\nTopics:\n{listing}",
                output=LensOut,
                system=prompt("system"),
            ),
            spec,
        )
        served = result.served_by
        wanted = set(batch)
        return [t for t in result.output.topics if t.node_id in wanted]

    found = await asyncio.gather(*(one(ids[i : i + BATCH]) for i in range(0, len(ids), BATCH)))
    seen: set[str] = set()
    topics = []
    for t in (t for batch in found for t in batch):
        label = " ".join(t.label.split())[:LABEL_MAX]
        if t.node_id in seen or not label:
            continue
        seen.add(t.node_id)
        summary = " ".join((t.summary or "").split())[:SUMMARY_MAX] or None
        topics.append(LensTopic(node_id=t.node_id, label=label, summary=summary))
    return Lens(kind=kind, version=version, topics=topics, model=served)

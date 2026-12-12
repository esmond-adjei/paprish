"""The PaperGraph as an answering model reads it: what the map shows, and nothing from the rest of the paper."""

from papergraph import Edge, EdgeType, Metric, Node, PaperGraph, VerificationStatus

TREE = EdgeType.CONTAINS


def _metric(m: Metric) -> str:
    value = f"{m.value:g}{' ' + m.unit if m.unit else ''}"
    parts = [f"{m.name} {value}"]
    if m.dataset:
        parts.append(f"on {m.dataset}")
    if m.baseline_name:
        base = f" {m.baseline_value:g}" if m.baseline_value is not None else ""
        parts.append(f"vs {m.baseline_name}{base}")
    return " ".join(parts)


def _node_lines(n: Node, indent: str) -> list[str]:
    head = f"{indent}- [{n.type.value}] {n.label}"
    if n.reference:
        r = n.reference
        who = r.authors_display or ", ".join(r.authors[:3])
        bits = [b for b in (who, str(r.year) if r.year else None, r.title) if b]
        if bits:
            head += f" ({'; '.join(bits)})"
    lines = [head]
    sub = indent + "  "
    if n.summary:
        lines.append(f"{sub}{n.summary}")
    lines.extend(f"{sub}Metric: {_metric(m)}" for m in n.metrics)
    if n.attributes:
        lines.append(f"{sub}Facts: " + "; ".join(f"{k} = {v}" for k, v in n.attributes.items()))
    for s in n.spans[:2]:
        lines.append(f'{sub}Quote (p. {s.page}): "{s.quote}"')
    return lines


def render_outline(graph: PaperGraph) -> str:
    by_id = {n.id: n for n in graph.nodes}
    kids: dict[str, list[str]] = {}
    for e in graph.edges:
        if e.type == TREE:
            kids.setdefault(e.source, []).append(e.target)
    lines = [f"TITLE: {graph.paper.title}", ""]
    seen: set[str] = set()

    def walk(nid: str, depth: int) -> None:
        n = by_id.get(nid)
        if n is None or nid in seen:
            return
        seen.add(nid)
        lines.extend(_node_lines(n, "  " * depth))
        for k in kids.get(nid, []):
            walk(k, depth + 1)

    walk(graph.root_id, 0)
    for n in graph.nodes:
        if n.id not in seen:
            walk(n.id, 0)

    relations = [e for e in graph.edges if e.type != TREE]
    if relations:
        lines += ["", "RELATIONS"]
        lines.extend(_relation(e, by_id) for e in relations if e.source in by_id and e.target in by_id)
    return "\n".join(lines).strip() + "\n"


def _relation(e: Edge, by_id: dict[str, Node]) -> str:
    line = f"- {by_id[e.source].label} --{e.type.value}--> {by_id[e.target].label}"
    return f"{line} ({e.rationale})" if e.rationale else line


def glance_words(graph: PaperGraph) -> int:
    """Words visible when the map first opens: the centre and its main topics' labels."""
    by_id = {n.id: n for n in graph.nodes}
    shown = [graph.root_id] + [e.target for e in graph.edges if e.type == TREE and e.source == graph.root_id]
    return sum(len(by_id[i].label.split()) for i in shown if i in by_id)


def verified_share(graph: PaperGraph) -> float:
    """Share of sourced nodes whose quote checks out and supports the label."""
    sourced = [n for n in graph.nodes if n.spans]
    if not sourced:
        return 0.0
    return sum(n.verification.status == VerificationStatus.VERIFIED for n in sourced) / len(sourced)

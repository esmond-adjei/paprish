import sys

from papergraph.schema import PaperGraph, compute_depths


def main() -> int:
    if len(sys.argv) != 2:
        print("usage: python -m papergraph GRAPH.json", file=sys.stderr)
        return 2
    with open(sys.argv[1], encoding="utf-8") as f:
        g = PaperGraph.model_validate_json(f.read())
    print(f"valid: {len(g.nodes)} nodes, {len(g.edges)} edges, max depth {max(compute_depths(g).values())}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

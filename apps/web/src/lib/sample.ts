import type { NodeType, PaperGraph } from "@/types/papergraph";
import raw from "../../../../fixtures/sample-papergraph.v2.json";

// Shape is enforced by `pnpm typecheck` (scripts/check-fixture.ts); JSON imports lose literal types.
export const sample = raw as unknown as PaperGraph;

export function countByType(graph: PaperGraph): [NodeType, number][] {
  const counts = new Map<NodeType, number>();
  for (const n of graph.nodes) counts.set(n.type, (counts.get(n.type) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

export function verifiedShare(graph: PaperGraph): number {
  const sourced = graph.nodes.filter((n) => !n.synthetic);
  const verified = sourced.filter((n) => n.verification?.status === "verified");
  return sourced.length === 0 ? 0 : verified.length / sourced.length;
}

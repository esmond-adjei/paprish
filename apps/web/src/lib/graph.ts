import type { MapEdit } from "@/types/library";
import type { Edge, Node, PaperGraph } from "@/types/papergraph";

export interface GraphIndex {
  graph: PaperGraph;
  byId: Map<string, Node>;
  children: Map<string, string[]>;
  parent: Map<string, string>;
  edgesOf: Map<string, Edge[]>;
  /** The paper whose map this is; absent on the demo, which cannot be changed. */
  paperId?: string;
  /** The map version shown. */
  version?: number;
  /** The map as built, before any lens or edit, whose names anchor the reader's edits. */
  built?: Map<string, Node>;
  /** The reader's changes, by the topic each landed on. */
  edits?: Map<string, MapEdit>;
  /** Topics the reader hid, as the map built them. */
  hidden?: { edit: MapEdit; node: Node }[];
}

export function indexGraph(graph: PaperGraph): GraphIndex {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const children = new Map<string, string[]>();
  const parent = new Map<string, string>();
  const edgesOf = new Map<string, Edge[]>();
  for (const e of graph.edges) {
    if (e.type === "contains") {
      const list = children.get(e.source);
      if (list) list.push(e.target);
      else children.set(e.source, [e.target]);
      parent.set(e.target, e.source);
    }
    for (const id of [e.source, e.target]) {
      const list = edgesOf.get(id);
      if (list) list.push(e);
      else edgesOf.set(id, [e]);
    }
  }
  return { graph, byId, children, parent, edgesOf };
}

export function node(index: GraphIndex, id: string): Node {
  const n = index.byId.get(id);
  if (!n) throw new Error(`unknown node ${id}`);
  return n;
}

export function ancestors(index: GraphIndex, id: string): string[] {
  const out: string[] = [];
  for (let p = index.parent.get(id); p !== undefined; p = index.parent.get(p)) out.push(p);
  return out;
}

export const isUnverified = (n: Node) =>
  !n.synthetic && (n.verification?.status === "partial" || n.verification?.status === "unverified");

export const isFailed = (n: Node) => n.verification?.status === "failed";

export const TYPE_LABEL: Record<Node["type"], string> = {
  gist: "Gist",
  question: "Question",
  claim: "Claim",
  method: "Method",
  result: "Result",
  limitation: "Limitation",
  definition: "Definition",
  prior_work: "Prior work",
  figure: "Figure",
};

export const EDGE_LABEL: Record<Edge["type"], [outgoing: string, incoming: string]> = {
  contains: ["Contains", "Part of"],
  supports: ["Supports", "Supported by"],
  contradicts: ["Contradicts", "Contradicted by"],
  mitigates: ["Mitigates", "Mitigated by"],
  builds_on: ["Builds on", "Built on by"],
  departs_from: ["Departs from", "Departed from by"],
  compared_with: ["Compared with", "Compared with"],
  illustrates: ["Illustrates", "Illustrated by"],
};

/** The gist's child a node descends from (its branch), or null for the gist itself. */
export function branchOf(index: GraphIndex, id: string): string | null {
  const root = index.graph.root_id;
  if (id === root) return null;
  let cur = id;
  for (let p = index.parent.get(cur); p !== undefined && p !== root; p = index.parent.get(cur))
    cur = p;
  return cur;
}

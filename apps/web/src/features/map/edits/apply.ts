import type { MapEdit } from "@/types/library";
import type { Edge, Node, PaperGraph } from "@/types/papergraph";

export type Edited = {
  graph: PaperGraph;
  /** Edits by the topic they landed on in this graph. */
  byNode: Map<string, MapEdit>;
  /** Hidden topics as the map built them, to list and bring back. */
  hidden: { edit: MapEdit; node: Node }[];
};

const sentencesOf = (n: Node) => new Set((n.spans ?? []).flatMap((s) => s.sentence_ids ?? []));

/** Finds the topic an edit was made on, even after a rebuild gave it a new id. */
function anchor(graph: PaperGraph, edit: MapEdit, taken: Set<string>): Node | undefined {
  const free = graph.nodes.filter((n) => !taken.has(n.id) && n.id !== graph.root_id);
  const same = free.find((n) => n.id === edit.node_id && n.type === edit.anchor_type);
  if (same) return same;
  const named = free.find((n) => n.type === edit.anchor_type && n.label === edit.anchor_label);
  if (named) return named;
  const wanted = new Set(edit.anchor_sentences ?? []);
  if (!wanted.size) return undefined;
  let best: Node | undefined;
  let most = 0;
  for (const n of free) {
    if (n.type !== edit.anchor_type) continue;
    const shared = [...sentencesOf(n)].filter((s) => wanted.has(s)).length;
    // Half the sentences in common, so a neighbouring topic is never mistaken for it.
    if (shared > most && shared * 2 >= wanted.size) [best, most] = [n, shared];
  }
  return best;
}

/** Where a topic the reader added hangs: under the topic it shares the most sentences with, else the main claim. */
function host(graph: PaperGraph, sentences: string[]): string {
  const wanted = new Set(sentences);
  let best = graph.root_id;
  let most = 0;
  let size = Number.POSITIVE_INFINITY;
  for (const n of graph.nodes) {
    if (n.id === graph.root_id) continue;
    const own = sentencesOf(n);
    const shared = [...own].filter((s) => wanted.has(s)).length;
    // Among equals the smaller topic wins: it says more precisely where the answer belongs.
    if (shared > most || (shared > 0 && shared === most && own.size < size))
      [best, most, size] = [n.id, shared, own.size];
  }
  return best;
}

/** The map as the reader shaped it: renamed, re-ranked, with hidden topics and everything inside them left out. */
export function applyEdits(built: PaperGraph, edits: MapEdit[]): Edited {
  if (!edits.length) return { graph: built, byNode: new Map(), hidden: [] };
  let graph = built;
  const byNode = new Map<string, MapEdit>();
  const taken = new Set<string>();
  const added: Node[] = [];
  const hung: Edge[] = [];
  for (const e of edits) {
    if (!e.added) continue;
    const at = host(built, e.anchor_sentences ?? []);
    added.push({
      id: e.node_id,
      type: "claim",
      label: e.added.label,
      summary: e.added.summary || null,
      importance: 0.5,
      spans: e.added.spans ?? [],
      tags: ["yours"],
    });
    hung.push({ id: `${e.node_id}:in`, source: at, target: e.node_id, type: "contains" });
  }
  if (added.length)
    graph = { ...graph, nodes: [...graph.nodes, ...added], edges: [...graph.edges, ...hung] };
  for (const e of edits) {
    if (e.added) {
      byNode.set(e.node_id, e);
      continue;
    }
    const n = anchor(graph, e, taken);
    if (!n) continue;
    taken.add(n.id);
    byNode.set(n.id, e);
  }
  const kids = new Map<string, string[]>();
  for (const e of graph.edges)
    if (e.type === "contains") kids.set(e.source, [...(kids.get(e.source) ?? []), e.target]);
  const gone = new Set<string>();
  const hidden: Edited["hidden"] = [];
  const original = new Map(graph.nodes.map((n) => [n.id, n]));
  for (const [id, e] of byNode) {
    if (!e.hidden) continue;
    const node = original.get(id);
    if (node) hidden.push({ edit: e, node });
    const stack = [id];
    while (stack.length) {
      const at = stack.pop() as string;
      if (gone.has(at)) continue;
      gone.add(at);
      stack.push(...(kids.get(at) ?? []));
    }
  }
  const nodes = graph.nodes
    .filter((n) => !gone.has(n.id))
    .map((n) => {
      const e = byNode.get(n.id);
      if (!e) return n;
      return { ...n, label: e.label || n.label, importance: e.importance ?? n.importance };
    });
  const edges = graph.edges.filter((e) => !gone.has(e.source) && !gone.has(e.target));
  return { graph: { ...graph, nodes, edges }, byNode, hidden };
}

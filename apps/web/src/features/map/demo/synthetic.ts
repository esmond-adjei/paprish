import type { Edge, Node, NodeType, PaperGraph } from "@/types/papergraph";

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

const WORDS =
  "attention model layer encoder decoder token sequence training result claim method baseline score parallel position head translation dataset gradient parse benchmark".split(
    " ",
  );

const BRANCHES: [NodeType, string][] = [
  ["claim", "Claims"],
  ["method", "Method"],
  ["result", "Results"],
  ["limitation", "Limits"],
  ["definition", "Key terms"],
  ["prior_work", "Prior work"],
];

const LINKS: Edge["type"][] = [
  "supports",
  "supports",
  "builds_on",
  "contradicts",
  "mitigates",
  "compared_with",
];

/** Deterministic PaperGraph of `n` nodes for layout and render benchmarks. */
export function syntheticGraph(
  n: number,
  seed = 1,
  opts: { priorWork?: boolean } = {},
): PaperGraph {
  const rand = rng(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T;
  const phrase = (k: number) => Array.from({ length: k }, () => pick(WORDS)).join(" ");
  const span = (i: number) => ({
    quote: `Synthetic sentence ${i}: ${phrase(12)}.`,
    page: 1 + (i % 15),
  });
  const status = () => {
    const r = rand();
    return r < 0.85 ? "verified" : r < 0.97 ? "partial" : "failed";
  };

  const nodes: Node[] = [];
  const edges: Edge[] = [];
  const add = (type: NodeType, extra: Partial<Node> = {}): string => {
    const id = `n${nodes.length}`;
    const label = phrase(4 + Math.floor(rand() * 6));
    nodes.push({
      id,
      type,
      label: label.charAt(0).toUpperCase() + label.slice(1),
      summary: `${phrase(14)}.`,
      importance: Math.round(rand() ** 1.6 * 100) / 100,
      spans: [span(nodes.length)],
      verification: { status: status() },
      contribution: rand() < 0.1,
      ...extra,
    });
    return id;
  };
  const contains = (source: string, target: string) =>
    edges.push({ id: `e${edges.length}`, source, target, type: "contains" });

  const root = add("gist", { importance: 1, verification: { status: "verified" } });
  contains(root, add("question", { importance: 0.95, verification: { status: "verified" } }));
  const branches =
    opts.priorWork === false ? BRANCHES.filter(([t]) => t !== "prior_work") : BRANCHES;
  const groups = branches.map(([type, label]) => {
    const id = add(type, {
      label,
      synthetic: true,
      spans: [],
      summary: null,
      importance: 0.7,
      contribution: false,
      verification: { status: "not_applicable" },
    });
    contains(root, id);
    return { id, type };
  });

  const open: { id: string; type: NodeType; depth: number }[] = groups.map((g) => ({
    ...g,
    depth: 1,
  }));
  while (nodes.length < n) {
    const at = Math.floor(rand() ** 0.7 * open.length);
    const parent = open[at];
    if (!parent) break;
    const id =
      parent.type === "prior_work"
        ? add("prior_work", {
            reference: { title: phrase(5), year: 2000 + Math.floor(rand() * 20) },
          })
        : add(parent.type);
    contains(parent.id, id);
    if (parent.depth < 6) open.push({ id, type: parent.type, depth: parent.depth + 1 });
  }

  const linkable = nodes.filter((x) => !x.synthetic).map((x) => x.id);
  const extra = Math.floor(n * 1.55);
  const seen = new Set<string>();
  for (let i = 0; i < extra; i++) {
    const source = pick(linkable);
    const target = pick(linkable);
    const key = `${source}>${target}`;
    if (source === target || seen.has(key)) continue;
    seen.add(key);
    edges.push({
      id: `e${edges.length}`,
      source,
      target,
      type: pick(LINKS),
      confidence: 0.5 + rand() / 2,
    });
  }

  return {
    schema_version: "2.0",
    profile: "research_paper",
    paper: { id: `synthetic:${n}:${seed}`, title: `Synthetic graph, ${n} nodes`, authors: [] },
    root_id: root,
    nodes,
    edges,
    provenance: { pipeline_version: "synthetic", hand_built: false },
  };
}

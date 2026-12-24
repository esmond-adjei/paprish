import type { Wrapped } from "@/features/map/canvas/engine/text";
import { type GraphIndex, isFailed } from "@/lib/graph";
import type { EdgeType, NodeType } from "@/types/papergraph";
import { measureNode } from "./mind/style";
import { bounds, type Laid, LIFT, type Note, type Placed } from "./types";

export const COLUMNS: { title: string; types: NodeType[] }[] = [
  { title: "Question", types: ["question"] },
  { title: "Methods", types: ["method", "definition"] },
  { title: "Evidence", types: ["result", "figure"] },
  { title: "Claims", types: ["claim", "limitation"] },
  { title: "Thesis", types: ["gist"] },
];
const ARGUMENT: ReadonlySet<EdgeType> = new Set([
  "supports",
  "contradicts",
  "mitigates",
  "builds_on",
  "illustrates",
]);
const GAP_X = 140;
const GAP_Y = 16;
const SWEEPS = 4;

/** Read left to right as the paper argues: the question, the methods, the evidence, the claims it supports, the thesis. */
export function layoutArgument(index: GraphIndex, opts: { hideFailed: boolean }): Laid {
  const pivot = index.graph.root_id;
  const column = new Map<string, number>();
  for (const n of index.graph.nodes) {
    const c = COLUMNS.findIndex((col) => col.types.includes(n.type));
    if (c === -1 || (opts.hideFailed && isFailed(n))) continue;
    if (n.synthetic && n.id !== pivot) continue;
    column.set(n.id, c);
  }
  const neighbours = new Map<string, string[]>();
  for (const e of index.graph.edges) {
    if (!ARGUMENT.has(e.type) || !column.has(e.source) || !column.has(e.target)) continue;
    if (e.source === e.target) continue;
    neighbours.set(e.source, [...(neighbours.get(e.source) ?? []), e.target]);
    neighbours.set(e.target, [...(neighbours.get(e.target) ?? []), e.source]);
  }
  // Topics outside every argument add noise, unless almost nothing is connected.
  let shown = [...column.keys()].filter((id) => id === pivot || neighbours.has(id));
  if (shown.length < 3) shown = [...column.keys()];

  const importance = (id: string) => index.byId.get(id)?.importance ?? 0;
  const cols: string[][] = COLUMNS.map((_, c) =>
    shown.filter((id) => column.get(id) === c).sort((a, b) => importance(b) - importance(a)),
  );
  // Barycentre ordering: each topic moves toward the average place of its neighbours, so fewer arrows cross.
  const rank = new Map<string, number>();
  const rerank = () => {
    for (const col of cols)
      col.forEach((id, i) => {
        rank.set(id, (i + 0.5) / col.length);
      });
  };
  rerank();
  for (let s = 0; s < SWEEPS; s++) {
    for (const col of cols) {
      const score = new Map(
        col.map((id) => {
          const ns = (neighbours.get(id) ?? []).filter((x) => column.get(x) !== column.get(id));
          const avg = ns.length
            ? ns.reduce((sum, x) => sum + (rank.get(x) ?? 0.5), 0) / ns.length
            : (rank.get(id) ?? 0.5);
          return [id, avg];
        }),
      );
      col.sort((a, b) => (score.get(a) ?? 0) - (score.get(b) ?? 0));
      rerank();
    }
  }

  const placed = new Map<string, Placed>();
  const lines = new Map<string, Wrapped>();
  const notes: Note[] = [];
  let x = 0;
  let top = 0;
  const boxes = cols.map((col) =>
    col.map((id) => {
      const n = index.byId.get(id);
      const role = id === pivot ? ("central" as const) : ("main" as const);
      return { id, role, ...measureNode(n?.label ?? id, role, Boolean(n?.contribution)) };
    }),
  );
  boxes.forEach((col, c) => {
    if (!col.length) return;
    const width = Math.max(...col.map((b) => b.w));
    const height = col.reduce((s, b) => s + b.h, 0) + (col.length - 1) * GAP_Y;
    let y = -height / 2;
    top = Math.min(top, y);
    for (const b of col) {
      placed.set(b.id, {
        id: b.id,
        x: x + (width - b.w) / 2,
        y,
        w: b.w,
        h: b.h,
        role: b.role,
        side: 1,
        depth: b.id === pivot ? 0 : 1,
        z: c * LIFT.argument,
        parent: null,
        branch: b.id,
        kids: 0,
        hiddenChildren: 0,
      });
      lines.set(b.id, b);
      y += b.h + GAP_Y;
    }
    notes.push({
      key: `column:${c}`,
      text: COLUMNS[c]?.title ?? "",
      x: x + width / 2,
      y: 0,
      size: 14,
      font: "sansMedium",
      tone: "muted",
      anchorX: "center",
      z: c * LIFT.argument,
    });
    x += width + GAP_X;
  });
  for (const n of notes) n.y = top - 44;

  return {
    layout: {
      view: "argument",
      pivot,
      placed,
      links: [],
      ...bounds(placed.values(), notes),
      vertical: false,
      elbow: false,
      relations: "all",
      notes,
      rules: [],
    },
    lines,
  };
}

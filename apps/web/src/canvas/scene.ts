import type { GraphIndex } from "@/lib/graph";
import { isUnverified } from "@/lib/graph";
import type { Edge } from "@/types/papergraph";
import type { MindLayout, Placed } from "@/views/mind/layout";
import type { Palette } from "./palette";

export interface NodeVisual {
  id: string;
  rect: Placed;
  fill: string;
  stroke: string;
  strokePx: number;
  text: string;
  textMuted: string;
  alpha: number;
  dashed: boolean;
  topRulePx: number;
  contribution: boolean;
  group: boolean;
  selected: boolean;
  importance: number;
  hasVisibleChildren: boolean;
}

export type DashStyle = "solid" | "dashed" | "dotted" | "dashdot";

export interface EdgeVisual {
  key: string;
  from: Placed;
  to: Placed;
  color: string;
  alpha: number;
  dash: DashStyle;
  tree: boolean;
}

export const EDGE_STYLE: Record<Edge["type"], { dash: DashStyle; strength: number }> = {
  contains: { dash: "solid", strength: 0.6 },
  supports: { dash: "solid", strength: 1 },
  contradicts: { dash: "dashed", strength: 1 },
  mitigates: { dash: "dashdot", strength: 1 },
  builds_on: { dash: "solid", strength: 0.6 },
  departs_from: { dash: "dashed", strength: 0.6 },
  compared_with: { dash: "dotted", strength: 1 },
  illustrates: { dash: "dotted", strength: 0.8 },
};

const DIM = 0.3;

export interface SceneInput {
  index: GraphIndex;
  layout: MindLayout;
  palette: Palette;
  selected: readonly string[];
  hovered: string | null;
  allEdges?: boolean;
}

export interface Scene {
  nodes: NodeVisual[];
  edges: EdgeVisual[];
  focus: Set<string> | null;
}

function pathToPivot(layout: MindLayout, id: string): string[] {
  const out: string[] = [];
  for (let cur: string | null = id; cur !== null; cur = layout.placed.get(cur)?.parent ?? null)
    out.push(cur);
  return out;
}

export function buildScene({
  index,
  layout,
  palette: p,
  selected,
  hovered,
  allEdges,
}: SceneInput): Scene {
  const sel = new Set(selected.filter((id) => layout.placed.has(id)));
  const neighbours = new Set<string>();
  const path = new Set<string>();
  for (const id of sel) {
    for (const e of index.edgesOf.get(id) ?? [])
      neighbours.add(e.source === id ? e.target : e.source);
    const placed = layout.placed.get(id);
    if (placed?.parent) neighbours.add(placed.parent);
    for (const [a, b] of layout.links) {
      if (a === id) neighbours.add(b);
    }
    for (const x of pathToPivot(layout, id)) path.add(x);
  }
  const focus = sel.size ? new Set([...sel, ...neighbours, ...path]) : null;

  const parents = new Set(layout.links.map(([a]) => a));
  const nodes: NodeVisual[] = [];
  for (const rect of layout.placed.values()) {
    const n = index.byId.get(rect.id);
    if (!n) continue;
    const isSel = sel.has(rect.id);
    const isNeighbour = !isSel && neighbours.has(rect.id);
    const group = Boolean(n.synthetic);
    const pale = n.type === "gist" || n.type === "question";
    let fill = group ? p.subtle : pale ? p.accentPale : p.surface;
    if (rect.id === hovered && !isSel) fill = p.hover;
    if (isSel) fill = p.accent;
    nodes.push({
      id: rect.id,
      rect,
      fill,
      stroke:
        isSel || isNeighbour
          ? p.accent
          : group
            ? p.subtle
            : n.type === "prior_work"
              ? p.line
              : p.lineStrong,
      strokePx: isNeighbour ? 2 : 1,
      text: isSel ? p.onAccent : p.ink,
      textMuted: isSel ? p.onAccent : p.muted,
      alpha: focus && !focus.has(rect.id) ? DIM : 1,
      dashed: isUnverified(n),
      topRulePx: n.type === "result" && !isSel ? 3 : 0,
      contribution: Boolean(n.contribution),
      group,
      selected: isSel,
      importance: n.importance,
      hasVisibleChildren: parents.has(rect.id),
    });
  }

  const edges: EdgeVisual[] = [];
  for (const [a, b] of layout.links) {
    const from = layout.placed.get(a);
    const to = layout.placed.get(b);
    if (!from || !to) continue;
    const onPath = path.has(a) && path.has(b);
    edges.push({
      key: `t:${a}>${b}`,
      from,
      to,
      color: onPath ? p.accent : p.lineStrong,
      alpha: focus && !onPath && !(focus.has(a) && focus.has(b)) ? DIM : 1,
      dash: "solid",
      tree: true,
    });
  }
  const relations = allEdges
    ? index.graph.edges.filter(
        (e) => e.type !== "contains" && !sel.has(e.source) && !sel.has(e.target),
      )
    : [];
  for (const e of relations) {
    const from = layout.placed.get(e.source);
    const to = layout.placed.get(e.target);
    if (!from || !to) continue;
    edges.push({
      key: `e:${e.id}`,
      from,
      to,
      color: p.line,
      alpha: focus ? DIM : 0.8,
      dash: EDGE_STYLE[e.type].dash,
      tree: false,
    });
  }
  for (const id of sel) {
    for (const e of index.edgesOf.get(id) ?? []) {
      if (e.type === "contains") continue;
      const from = layout.placed.get(e.source);
      const to = layout.placed.get(e.target);
      if (!from || !to) continue;
      const style = EDGE_STYLE[e.type];
      edges.push({
        key: `e:${e.id}`,
        from,
        to,
        color: p.accent,
        alpha: style.strength * (0.45 + 0.55 * (e.confidence ?? 1)),
        dash: style.dash,
        tree: false,
      });
    }
  }
  return { nodes, edges, focus };
}

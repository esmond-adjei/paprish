import { ROLES } from "@/features/map/views/mind/style";
import type { Note, Placed, ViewLayout } from "@/features/map/views/types";
import type { GraphIndex } from "@/lib/graph";
import { hueOf, isUnverified } from "@/lib/graph";
import type { Palette } from "@/lib/palette";
import type { Edge } from "@/types/papergraph";
import { textWidth, type Wrapped } from "./engine/text";

export type NodeKind = "box" | "underline";

export interface NodeVisual {
  id: string;
  rect: Placed;
  kind: NodeKind;
  fill: string;
  fillAlpha: number;
  /** Border of a box, or the underline of a subtopic. */
  stroke: string;
  ring: "none" | "neighbour" | "selected";
  text: string;
  /** Label colour when drawn on the page beside the node (overview tier). */
  farText: string;
  alpha: number;
  dashed: boolean;
  radius: number;
  contribution: boolean;
  importance: number;
  selected: boolean;
  lines: string[];
  cut: boolean;
  branchLine: string;
}

export interface Badge {
  /** The node it toggles. */
  id: string;
  x: number;
  y: number;
  r: number;
  /** Half the width: the radius for one or two digits, wider as a pill for more. */
  hw: number;
  size: number;
  label: string;
  colour: string;
  alpha: number;
}

export type DashStyle = "solid" | "dashed" | "dotted" | "dashdot";

export interface Ribbon {
  key: string;
  from: string;
  to: string;
  color: string;
  alpha: number;
  w0: number;
  w1: number;
  elbow: boolean;
}

export interface Relation {
  key: string;
  from: string;
  to: string;
  color: string;
  alpha: number;
  dash: DashStyle;
  arrow: boolean;
  vertical: boolean;
  /** A straight thread between centres, for tree links between floors of the depth stack. */
  thread?: boolean;
}

export interface Floor {
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  fill: string;
  stroke: string;
}

export interface PageNote extends Note {
  color: string;
}

export interface Rule {
  points: [number, number, number, number];
  color: string;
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

const DIM = 0.35;
const BADGE_R = 10;
/** A forgotten topic can still be read. */
const FAINT = 0.5;

export interface SceneInput {
  index: GraphIndex;
  layout: ViewLayout;
  lines: ReadonlyMap<string, Wrapped>;
  palette: Palette;
  selected: readonly string[];
  hovered: string | null;
  hideFailed?: boolean;
  allEdges?: boolean;
  /** How strongly each topic is drawn, from 0 to 1; those left out are drawn in full. */
  fade?: ReadonlyMap<string, number>;
}

export interface Scene {
  nodes: NodeVisual[];
  badges: Badge[];
  ribbons: Ribbon[];
  relations: Relation[];
  notes: PageNote[];
  rules: Rule[];
  floors: Floor[];
  /** Relations pass behind topics when every one is drawn, so they never cover a label. */
  relationsBehind: boolean;
  focus: Set<string> | null;
}

/** Where a node's children connect: the outer edge of a box, or the outer end of an underline. */
export function outAnchor(p: Placed, side: -1 | 1): [number, number] {
  const x = side === 1 ? p.x + p.w : p.x;
  return p.role === "sub" ? [x, p.y + p.h] : [x, p.y + p.h / 2];
}

/** Where a node's incoming line arrives: the inner edge of a box, or the inner end of an underline. */
export function inAnchor(p: Placed): [number, number] {
  const x = p.side === -1 ? p.x + p.w : p.x;
  return p.role === "sub" ? [x, p.y + p.h] : [x, p.y + p.h / 2];
}

export function badgeCentre(p: Placed, hw = BADGE_R): [number, number] {
  const side = p.side === 0 ? 1 : p.side;
  const [x, y] = outAnchor(p, side);
  return [x + side * (hw + 3), y];
}

/** Badge label size and half width; counts past two digits widen into a pill. */
export function badgeShape(label: string): { size: number; hw: number } {
  const size = label.length > 2 ? 10 : 11.5;
  return { size, hw: Math.max(BADGE_R, (textWidth("sansMedium", size, label) + 12) / 2) };
}

function pathToPivot(layout: ViewLayout, id: string): string[] {
  const out: string[] = [];
  for (let cur: string | null = id; cur !== null; cur = layout.placed.get(cur)?.parent ?? null)
    out.push(cur);
  return out;
}

export function buildScene(input: SceneInput): Scene {
  const { index, layout, lines, palette: p, selected, hovered, allEdges, fade } = input;
  const sel = new Set(selected.filter((id) => layout.placed.has(id)));
  const neighbours = new Set<string>();
  const path = new Set<string>();
  for (const id of sel) {
    for (const e of index.edgesOf.get(id) ?? [])
      neighbours.add(e.source === id ? e.target : e.source);
    const placed = layout.placed.get(id);
    if (placed?.parent) neighbours.add(placed.parent);
    for (const [a, b] of layout.links) if (a === id) neighbours.add(b);
    for (const x of pathToPivot(layout, id)) path.add(x);
  }
  const focus = sel.size ? new Set([...sel, ...neighbours, ...path]) : null;
  const kept = (id: string) => (sel.has(id) ? 1 : FAINT + (1 - FAINT) * (fade?.get(id) ?? 1));
  const dim = (id: string) => Math.min(kept(id), focus && !focus.has(id) ? DIM : 1);
  const colourOf = (pl: Placed) => p.branch[hueOf(index, pl.branch)];
  const expanded = new Set(layout.links.map(([a]) => a));

  const nodes: NodeVisual[] = [];
  const badges: Badge[] = [];
  for (const rect of layout.placed.values()) {
    const n = index.byId.get(rect.id);
    if (!n) continue;
    const isSel = sel.has(rect.id);
    const isHover = rect.id === hovered && !isSel;
    const colour = colourOf(rect);
    const central = rect.role === "central";
    const sub = rect.role === "sub";
    nodes.push({
      id: rect.id,
      rect,
      kind: sub ? "underline" : "box",
      fill: central ? p.ink : sub ? (isSel ? p.accentPale : p.hover) : colour.fill,
      fillAlpha: sub ? (isSel || isHover ? 1 : 0) : 1,
      stroke: sub ? colour.line : central ? p.page : p.onBranch,
      ring: isSel ? "selected" : isHover && !sub ? "neighbour" : "none",
      text: central ? p.page : sub ? p.ink : p.onBranch,
      farText: isSel ? p.accent : p.ink,
      alpha: dim(rect.id),
      dashed: isUnverified(n),
      radius: ROLES[rect.role].radius * (p.corner ?? 1),
      contribution: Boolean(n.contribution),
      importance: n.importance,
      selected: isSel,
      lines: lines.get(rect.id)?.lines ?? [n.label],
      cut: lines.get(rect.id)?.cut ?? false,
      branchLine: central ? p.ink : colour.line,
    });

    const showCollapse =
      rect.kids > 0 && expanded.has(rect.id) && (isSel || rect.id === hovered) && !central;
    if (rect.hiddenChildren > 0 || showCollapse) {
      const label = rect.hiddenChildren > 0 ? String(rect.hiddenChildren) : "−";
      const { size, hw } = badgeShape(label);
      const [x, y] = badgeCentre(rect, hw);
      badges.push({
        id: rect.id,
        x,
        y,
        r: BADGE_R,
        hw,
        size,
        label,
        colour: central ? p.ink : colour.line,
        alpha: dim(rect.id),
      });
    }
  }

  const ribbons: Ribbon[] = [];
  const relations: Relation[] = [];
  const threads = layout.view === "stack";
  for (const [a, b] of layout.links) {
    const from = layout.placed.get(a);
    const to = layout.placed.get(b);
    if (!from || !to) continue;
    const width =
      from.role === "central" ? [5, 2.6] : from.role === "main" ? [2.4, 1.8] : [1.8, 1.8];
    const onPath = path.has(a) && path.has(b);
    if (threads) {
      relations.push({
        key: `${a}>${b}`,
        from: a,
        to: b,
        color: colourOf(to).line,
        alpha: focus && !onPath && !(focus.has(a) && focus.has(b)) ? DIM * 0.6 : 0.7,
        dash: "solid",
        arrow: false,
        vertical: false,
        thread: true,
      });
      continue;
    }
    ribbons.push({
      key: `${a}>${b}`,
      from: a,
      to: b,
      color: colourOf(to).line,
      alpha: Math.min(kept(b), focus && !onPath && !(focus.has(a) && focus.has(b)) ? DIM : 1),
      w0: width[0] ?? 2,
      w1: width[1] ?? 2,
      elbow: layout.elbow,
    });
  }

  const seen = new Set<string>();
  const everyRelation = layout.relations === "all";
  const addRelation = (e: Edge, color: string, alpha: number) => {
    if (e.type === "contains" || seen.has(e.id)) return;
    if (!layout.placed.has(e.source) || !layout.placed.has(e.target)) return;
    seen.add(e.id);
    relations.push({
      key: e.id,
      from: e.source,
      to: e.target,
      color,
      alpha,
      dash: EDGE_STYLE[e.type].dash,
      arrow: everyRelation,
      vertical: layout.vertical,
    });
  };
  for (const id of sel) {
    for (const e of index.edgesOf.get(id) ?? []) {
      addRelation(e, p.accent, EDGE_STYLE[e.type].strength * (0.45 + 0.55 * (e.confidence ?? 1)));
    }
  }
  if (allEdges || everyRelation)
    for (const e of index.graph.edges) {
      const touches = focus?.has(e.source) && focus.has(e.target);
      addRelation(e, everyRelation ? p.icon : p.lineStrong, focus && !touches ? DIM * 0.6 : 0.75);
    }

  const notes = layout.notes.map((n) => ({ ...n, color: n.tone === "ink" ? p.ink : p.muted }));
  const rules = layout.rules.map((points) => ({ points, color: p.line }));
  const floors = (layout.planes ?? []).map((f) => ({ ...f, fill: p.ink, stroke: p.lineStrong }));
  return {
    nodes,
    badges,
    ribbons,
    relations,
    notes,
    rules,
    floors,
    relationsBehind: everyRelation,
    focus,
  };
}

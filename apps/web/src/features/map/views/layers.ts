import { wrapLines } from "@/features/map/canvas/engine/text";
import { type GraphIndex, isFailed } from "@/lib/graph";
import { measureNode, type Role, roleOf } from "./mind/style";
import { bounds, type Laid, LIFT, type Note, type Placed } from "./types";

const INDENT = 34;
const GAP: Record<Role, number> = { central: 18, main: 10, sub: 6 };
const QUOTE = { size: 13, lineHeight: 1.45, width: 520, lines: 4 };

export interface LayersOptions {
  collapsed: ReadonlySet<string>;
  hideFailed: boolean;
  /** Show each topic's source sentence under it: the deepest layer. */
  quotes: boolean;
}

/** The whole contains tree, prior work included. */
export function layersChildren(index: GraphIndex, id: string, hideFailed: boolean): string[] {
  return (index.children.get(id) ?? []).filter((c) => {
    const n = index.byId.get(c);
    return n && !(hideFailed && isFailed(n));
  });
}

/** The tree as an indented list from the gist down, ending at the source sentences. */
export function layoutLayers(index: GraphIndex, opts: LayersOptions): Laid {
  const pivot = index.graph.root_id;
  const placed = new Map<string, Placed>();
  const links: [string, string][] = [];
  const notes: Note[] = [];
  const lines = new Map<string, { lines: string[] }>();
  const count = (id: string): number =>
    layersChildren(index, id, opts.hideFailed).reduce((s, c) => s + 1 + count(c), 0);
  let y = 0;

  const walk = (id: string, depth: number, parent: string | null, branch: string | null) => {
    const n = index.byId.get(id);
    if (!n || placed.has(id)) return;
    const role = roleOf(depth);
    const box = measureNode(n.label, role, n.contribution);
    const kids = layersChildren(index, id, opts.hideFailed);
    const closed = opts.collapsed.has(id) && kids.length > 0;
    const x = depth * INDENT;
    placed.set(id, {
      id,
      x,
      y,
      w: box.w,
      h: box.h,
      role,
      side: 1,
      depth,
      z: -depth * LIFT.layers,
      parent,
      branch,
      kids: kids.length,
      hiddenChildren: closed ? count(id) : 0,
    });
    lines.set(id, { lines: box.lines });
    y += box.h;
    const span = n.spans?.[0];
    if (opts.quotes && span) {
      const wrapped = wrapLines(
        `“${span.quote}” p. ${span.page}`,
        "serif",
        QUOTE.size,
        QUOTE.width,
        QUOTE.lines,
      );
      notes.push({
        key: `quote:${id}`,
        text: wrapped.join("\n"),
        x: x + 6,
        y: y + 6,
        size: QUOTE.size,
        lineHeight: QUOTE.lineHeight,
        font: "serif",
        tone: "muted",
        anchorX: "left",
        z: -depth * LIFT.layers,
      });
      y += 6 + wrapped.length * QUOTE.size * QUOTE.lineHeight + 4;
    }
    y += GAP[role];
    if (closed) return;
    for (const k of kids) {
      links.push([id, k]);
      walk(k, depth + 1, id, depth === 0 ? k : branch);
    }
  };
  walk(pivot, 0, null, null);

  return {
    layout: {
      view: "layers",
      pivot,
      placed,
      links,
      ...bounds(placed.values(), notes),
      vertical: false,
      elbow: true,
      relations: "selection",
      notes,
      rules: [],
    },
    lines,
  };
}

/** The shared open and closed state for "open to this depth": closed are the nodes at `depth` with children. */
export function closedAtDepth(index: GraphIndex, depth: number): Set<string> {
  const out = new Set<string>();
  const walk = (id: string, d: number) => {
    const kids = layersChildren(index, id, false);
    if (d >= depth && kids.length) {
      out.add(id);
      return;
    }
    for (const k of kids) walk(k, d + 1);
  };
  walk(index.graph.root_id, 0);
  return out;
}

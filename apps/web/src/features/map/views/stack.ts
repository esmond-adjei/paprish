import { wrapLines } from "@/features/map/canvas/engine/text";
import type { GraphIndex } from "@/lib/graph";
import { layersChildren } from "./layers";
import { measureNode, roleOf } from "./mind/style";
import { type Laid, LIFT, type Note, type Placed, type Plane } from "./types";

const GAP_X = 28;
const GAP_Y = 22;
const MARGIN = 60;
const ASPECT = 1.7;
const QUOTE = { size: 13, lineHeight: 1.4, width: 300, lines: 4 };
export const LEVEL_NAMES = ["Main claim", "Main points", "Details", "Finer details"];
export const SOURCES = "Source sentences";

interface Cell {
  w: number;
  h: number;
}

/** Row-major grid of cells, about ASPECT wide per tall, centred on the origin. */
function grid(cells: Cell[]): { x: number; y: number }[] {
  if (!cells.length) return [];
  const cw = Math.max(...cells.map((c) => c.w)) + GAP_X;
  const ch = Math.max(...cells.map((c) => c.h)) + GAP_Y;
  const cols = Math.max(1, Math.round(Math.sqrt((cells.length * ASPECT * ch) / cw)));
  const rows = Math.ceil(cells.length / cols);
  const width = Math.min(cols, cells.length) * cw - GAP_X;
  const height = rows * ch - GAP_Y;
  return cells.map((c, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const inRow = Math.min(cols, cells.length - row * cols);
    // A short last row is centred, so the plane stays balanced.
    const shift = ((cols - inRow) * cw) / 2;
    return {
      x: -width / 2 + shift + col * cw + (cw - GAP_X - c.w) / 2,
      y: -height / 2 + row * ch + (ch - GAP_Y - c.h) / 2,
    };
  });
}

/** One floor per depth: the gist on top, each level below, source sentences at the bottom. */
export function layoutStack(index: GraphIndex, opts: { hideFailed: boolean }): Laid {
  const pivot = index.graph.root_id;
  const levels: string[][] = [];
  const parentOf = new Map<string, string | null>();
  const branchOf = new Map<string, string | null>();
  const links: [string, string][] = [];
  const seen = new Set<string>();
  const walk = (id: string, depth: number, parent: string | null, branch: string | null) => {
    if (seen.has(id) || !index.byId.has(id)) return;
    seen.add(id);
    if (!levels[depth]) levels[depth] = [];
    levels[depth]?.push(id);
    parentOf.set(id, parent);
    branchOf.set(id, branch);
    const kids = layersChildren(index, id, opts.hideFailed);
    for (const k of kids) {
      links.push([id, k]);
      walk(k, depth + 1, id, depth === 0 ? k : branch);
    }
  };
  walk(pivot, 0, null, null);
  // Depth-first order puts each node's children together, so a level lines up with the one above.

  const placed = new Map<string, Placed>();
  const lines = new Map<string, { lines: string[] }>();
  const notes: Note[] = [];
  const planes: Plane[] = [];
  const floor = (
    key: string,
    label: string,
    z: number,
    boxes: { x: number; y: number; w: number; h: number }[],
  ) => {
    const minX = Math.min(...boxes.map((b) => b.x)) - MARGIN;
    const minY = Math.min(...boxes.map((b) => b.y)) - MARGIN;
    const maxX = Math.max(...boxes.map((b) => b.x + b.w)) + MARGIN;
    const maxY = Math.max(...boxes.map((b) => b.y + b.h)) + MARGIN;
    planes.push({ key, x: minX, y: minY, w: maxX - minX, h: maxY - minY, z });
    notes.push({
      key: `floor:${key}`,
      text: label,
      x: minX + 20,
      y: minY + 16,
      size: 15,
      font: "sansMedium",
      tone: "muted",
      anchorX: "left",
      z,
    });
  };

  levels.forEach((ids, depth) => {
    const role = roleOf(depth);
    const z = -depth * LIFT.stack;
    const boxes = ids.map((id) => {
      const n = index.byId.get(id);
      return measureNode(n?.label ?? "", role, n?.contribution);
    });
    const at = grid(boxes);
    ids.forEach((id, i) => {
      const b = boxes[i];
      const p = at[i];
      if (!b || !p) return;
      placed.set(id, {
        id,
        x: p.x,
        y: p.y,
        w: b.w,
        h: b.h,
        role,
        side: 1,
        depth,
        z,
        parent: parentOf.get(id) ?? null,
        branch: branchOf.get(id) ?? null,
        kids: layersChildren(index, id, opts.hideFailed).length,
        hiddenChildren: 0,
      });
      lines.set(id, { lines: b.lines });
    });
    floor(
      `level:${depth}`,
      LEVEL_NAMES[Math.min(depth, LEVEL_NAMES.length - 1)] ?? "",
      z,
      [...placed.values()].filter((p) => p.depth === depth),
    );
  });

  const quoted = levels.flat().flatMap((id) => {
    const span = index.byId.get(id)?.spans?.[0];
    if (!span) return [];
    const text = wrapLines(
      `“${span.quote}” p. ${span.page}`,
      "serif",
      QUOTE.size,
      QUOTE.width,
      QUOTE.lines,
    );
    return [{ id, text, w: QUOTE.width, h: text.length * QUOTE.size * QUOTE.lineHeight }];
  });
  if (quoted.length) {
    const z = -levels.length * LIFT.stack;
    const at = grid(quoted);
    const boxes = quoted.map((q, i) => ({ x: at[i]?.x ?? 0, y: at[i]?.y ?? 0, w: q.w, h: q.h }));
    quoted.forEach((q, i) => {
      notes.push({
        key: `source:${q.id}`,
        text: q.text.join("\n"),
        x: boxes[i]?.x ?? 0,
        y: boxes[i]?.y ?? 0,
        size: QUOTE.size,
        lineHeight: QUOTE.lineHeight,
        font: "serif",
        tone: "ink",
        anchorX: "left",
        z,
      });
    });
    floor("sources", SOURCES, z, boxes);
  }

  const width = Math.max(0, ...planes.map((p) => p.w));
  const height = Math.max(0, ...planes.map((p) => p.h));
  return {
    layout: {
      view: "stack",
      pivot,
      placed,
      links,
      width,
      height,
      vertical: false,
      elbow: false,
      relations: "selection",
      notes,
      rules: [],
      planes,
    },
    lines,
  };
}

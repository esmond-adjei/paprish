import type { GraphIndex } from "@/lib/graph";
import { isFailed } from "@/lib/graph";

export const CARD_W = 240;
export const CARD_H = 104;
export const GROUP_H = 72;
const COL_GAP = 60;
const ROW_GAP = 14;
const BRANCH_GAP = 36;

export interface Placed {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  side: -1 | 0 | 1;
  depth: number;
  parent: string | null;
  hiddenChildren: number;
}

export interface MindLayout {
  pivot: string;
  placed: Map<string, Placed>;
  links: [parent: string, child: string][];
  width: number;
  height: number;
}

export interface MindOptions {
  collapsed: ReadonlySet<string>;
  hideFailed: boolean;
}

export function mindPivot(index: GraphIndex): string {
  return index.graph.nodes.find((n) => n.type === "question")?.id ?? index.graph.root_id;
}

/** Children as the mind map shows them: the pivot borrows the root's other branches; prior work lives in the citation view. */
export function mindChildren(
  index: GraphIndex,
  id: string,
  opts: Pick<MindOptions, "hideFailed">,
): string[] {
  const root = index.graph.root_id;
  const pivot = mindPivot(index);
  let ids = index.children.get(id) ?? [];
  if (id === pivot && pivot !== root) {
    ids = [...(index.children.get(root) ?? []).filter((c) => c !== pivot), ...ids];
  }
  return ids.filter((c) => {
    const n = index.byId.get(c);
    if (!n) return false;
    if (opts.hideFailed && isFailed(n)) return false;
    return !(id === pivot && n.type === "prior_work");
  });
}

/** Two layers below the pivot are open; deeper subtrees start collapsed. */
export function defaultCollapsed(index: GraphIndex): Set<string> {
  const out = new Set<string>();
  const pivot = mindPivot(index);
  for (const branch of mindChildren(index, pivot, { hideFailed: false })) {
    for (const child of mindChildren(index, branch, { hideFailed: false })) {
      if ((index.children.get(child) ?? []).length > 0) out.add(child);
    }
  }
  return out;
}

const heightOf = (index: GraphIndex, id: string) =>
  index.byId.get(id)?.synthetic ? GROUP_H : CARD_H;

function countDescendants(index: GraphIndex, id: string, opts: MindOptions): number {
  let total = 0;
  for (const c of mindChildren(index, id, opts)) total += 1 + countDescendants(index, c, opts);
  return total;
}

export function layoutMind(index: GraphIndex, opts: MindOptions): MindLayout {
  const pivot = mindPivot(index);
  const placed = new Map<string, Placed>();
  const links: [string, string][] = [];
  const visibleKids = (id: string) => (opts.collapsed.has(id) ? [] : mindChildren(index, id, opts));

  const extent = new Map<string, number>();
  const measure = (id: string): number => {
    const kids = visibleKids(id);
    const own = heightOf(index, id);
    const stacked =
      kids.reduce((sum, k) => sum + measure(k), 0) + Math.max(0, kids.length - 1) * ROW_GAP;
    const h = Math.max(own, stacked);
    extent.set(id, h);
    return h;
  };

  const place = (id: string, parent: string | null, side: -1 | 1, depth: number, top: number) => {
    const h = heightOf(index, id);
    const block = extent.get(id) ?? h;
    const x = side === 1 ? depth * (CARD_W + COL_GAP) : -depth * (CARD_W + COL_GAP);
    const kids = visibleKids(id);
    const hidden = opts.collapsed.has(id) ? countDescendants(index, id, opts) : 0;
    placed.set(id, {
      id,
      x,
      y: top + (block - h) / 2,
      w: CARD_W,
      h,
      side,
      depth,
      parent,
      hiddenChildren: hidden,
    });
    const stacked =
      kids.reduce((s, k) => s + (extent.get(k) ?? 0), 0) + Math.max(0, kids.length - 1) * ROW_GAP;
    let y = top + (block - stacked) / 2;
    for (const k of kids) {
      links.push([id, k]);
      place(k, id, side, depth + 1, y);
      y += (extent.get(k) ?? 0) + ROW_GAP;
    }
  };

  const branches = visibleKids(pivot);
  const sizes = new Map(branches.map((b) => [b, measure(b)]));
  const left: string[] = [];
  const right: string[] = [];
  let leftLoad = 0;
  let rightLoad = 0;
  for (const b of [...branches].sort((a, z) => (sizes.get(z) ?? 0) - (sizes.get(a) ?? 0))) {
    const size = (sizes.get(b) ?? 0) + BRANCH_GAP;
    if (leftLoad <= rightLoad) {
      left.push(b);
      leftLoad += size;
    } else {
      right.push(b);
      rightLoad += size;
    }
  }
  const sides = [left, right];
  for (const list of sides) list.sort((a, z) => branches.indexOf(a) - branches.indexOf(z));

  const pivotH = heightOf(index, pivot);
  sides.forEach((list, i) => {
    const side = i === 0 ? -1 : 1;
    const total =
      list.reduce((s, b) => s + (sizes.get(b) ?? 0), 0) + Math.max(0, list.length - 1) * BRANCH_GAP;
    let y = -total / 2;
    for (const b of list) {
      links.push([pivot, b]);
      place(b, pivot, side, 1, y);
      y += (sizes.get(b) ?? 0) + BRANCH_GAP;
    }
  });
  const pivotHidden = opts.collapsed.has(pivot) ? countDescendants(index, pivot, opts) : 0;
  placed.set(pivot, {
    id: pivot,
    x: 0,
    y: -pivotH / 2,
    w: CARD_W,
    h: pivotH,
    side: 0,
    depth: 0,
    parent: null,
    hiddenChildren: pivotHidden,
  });

  let minX = 0;
  let maxX = 0;
  let minY = 0;
  let maxY = 0;
  for (const p of placed.values()) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x + p.w);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y + p.h);
  }
  return { pivot, placed, links, width: maxX - minX, height: maxY - minY };
}

import type { GraphIndex } from "@/lib/graph";
import { isFailed } from "@/lib/graph";
import { closedAtDepth } from "../layers";
import { bounds, LIFT, type Placed, type ViewLayout } from "../types";
import type { Role } from "./style";

/** Horizontal gap from a parent to its children, by the parent's role. */
const H_GAP: Record<Role, number> = { central: 72, main: 44, sub: 30 };
/** Vertical gap between siblings, by the siblings' role. */
const V_GAP: Record<Role, number> = { central: 0, main: 28, sub: 6 };

export interface Size {
  w: number;
  h: number;
  role: Role;
}

export interface MindOptions {
  collapsed: ReadonlySet<string>;
  hideFailed: boolean;
  sizes: ReadonlyMap<string, Size>;
}

/** The gist sits at the centre: the paper's main claim. */
export const mindPivot = (index: GraphIndex): string => index.graph.root_id;

/** Children as the mind map shows them. Prior work lives in the citation view. */
export function mindChildren(
  index: GraphIndex,
  id: string,
  opts: { hideFailed: boolean },
): string[] {
  const pivot = mindPivot(index);
  return (index.children.get(id) ?? []).filter((c) => {
    const n = index.byId.get(c);
    if (!n) return false;
    if (opts.hideFailed && isFailed(n)) return false;
    return !(id === pivot && n.type === "prior_work");
  });
}

/** Main topics start closed, so the first screen is the centre and its branches; prior work included, for the layers view. */
export function defaultCollapsed(index: GraphIndex): Set<string> {
  return closedAtDepth(index, 1);
}

/** Whether every branch of the mind map is open, or null when there is nothing to open. */
export function mindAllOpen(
  index: GraphIndex,
  opts: { collapsed: ReadonlySet<string>; hideFailed: boolean },
): boolean | null {
  let open: boolean | null = null;
  const walk = (id: string): boolean =>
    mindChildren(index, id, opts).every((c) => {
      if (!mindChildren(index, c, opts).length) return true;
      open = !opts.collapsed.has(c);
      return open && walk(c);
    });
  walk(mindPivot(index));
  return open;
}

function countDescendants(index: GraphIndex, id: string, hideFailed: boolean): number {
  let total = 0;
  for (const c of mindChildren(index, id, { hideFailed }))
    total += 1 + countDescendants(index, c, hideFailed);
  return total;
}

export function layoutMind(index: GraphIndex, opts: MindOptions): ViewLayout {
  const pivot = mindPivot(index);
  const placed = new Map<string, Placed>();
  const links: [string, string][] = [];
  const sizeOf = (id: string): Size => opts.sizes.get(id) ?? { w: 160, h: 32, role: "sub" };
  const visibleKids = (id: string) => (opts.collapsed.has(id) ? [] : mindChildren(index, id, opts));

  const extent = new Map<string, number>();
  const measure = (id: string): number => {
    const kids = visibleKids(id);
    const gap = kids.length ? V_GAP[sizeOf(kids[0] ?? id).role] : 0;
    const stacked =
      kids.reduce((sum, k) => sum + measure(k), 0) + Math.max(0, kids.length - 1) * gap;
    const h = Math.max(sizeOf(id).h, stacked);
    extent.set(id, h);
    return h;
  };

  const place = (id: string, parent: Placed, branch: string, side: -1 | 1, top: number) => {
    const s = sizeOf(id);
    const block = extent.get(id) ?? s.h;
    const gapX = H_GAP[parent.role];
    const x = side === 1 ? parent.x + parent.w + gapX : parent.x - gapX - s.w;
    // Subtopics sit with their underline level with the middle of their children.
    const y = top + (block - s.h) / 2;
    const kids = visibleKids(id);
    const me: Placed = {
      id,
      x,
      y,
      w: s.w,
      h: s.h,
      role: s.role,
      side,
      depth: parent.depth + 1,
      z: -(parent.depth + 1) * LIFT.mind,
      parent: parent.id,
      branch,
      kids: mindChildren(index, id, opts).length,
      hiddenChildren: opts.collapsed.has(id) ? countDescendants(index, id, opts.hideFailed) : 0,
    };
    placed.set(id, me);
    const gap = kids.length ? V_GAP[sizeOf(kids[0] ?? id).role] : 0;
    const stacked =
      kids.reduce((sum, k) => sum + (extent.get(k) ?? 0), 0) + Math.max(0, kids.length - 1) * gap;
    let ky = top + (block - stacked) / 2;
    for (const k of kids) {
      links.push([id, k]);
      place(k, me, branch, side, ky);
      ky += (extent.get(k) ?? 0) + gap;
    }
  };

  const ps = sizeOf(pivot);
  const root: Placed = {
    id: pivot,
    x: -ps.w / 2,
    y: -ps.h / 2,
    w: ps.w,
    h: ps.h,
    role: ps.role,
    side: 0,
    depth: 0,
    z: 0,
    parent: null,
    branch: null,
    kids: mindChildren(index, pivot, opts).length,
    hiddenChildren: opts.collapsed.has(pivot) ? countDescendants(index, pivot, opts.hideFailed) : 0,
  };
  placed.set(pivot, root);

  const branches = visibleKids(pivot);
  const sizes = new Map(branches.map((b) => [b, measure(b)]));
  const sideOf = branchSides(index, opts.hideFailed);
  const right = branches.filter((b) => sideOf.get(b) !== -1);
  const left = branches.filter((b) => sideOf.get(b) === -1);
  for (const [list, side] of [
    [right, 1],
    [left, -1],
  ] as const) {
    const total =
      list.reduce((s, b) => s + (sizes.get(b) ?? 0), 0) + Math.max(0, list.length - 1) * V_GAP.main;
    let y = -total / 2;
    for (const b of list) {
      links.push([pivot, b]);
      place(b, root, b, side, y);
      y += (sizes.get(b) ?? 0) + V_GAP.main;
    }
  }

  return {
    view: "mind",
    pivot,
    placed,
    links,
    ...bounds(placed.values()),
    vertical: false,
    elbow: false,
    relations: "selection",
    notes: [],
    rules: [],
  };
}

/** Each branch's side, balanced by full subtree size so opening or closing it never flips it across the centre. */
export function branchSides(index: GraphIndex, hideFailed: boolean): Map<string, -1 | 1> {
  const pivot = mindPivot(index);
  const branches = mindChildren(index, pivot, { hideFailed });
  const weight = new Map(branches.map((b) => [b, 1 + countDescendants(index, b, hideFailed)]));
  const out = new Map<string, -1 | 1>();
  let right = 0;
  let left = 0;
  for (const b of [...branches].sort((a, z) => (weight.get(z) ?? 0) - (weight.get(a) ?? 0))) {
    const w = weight.get(b) ?? 1;
    if (right <= left) {
      out.set(b, 1);
      right += w;
    } else {
      out.set(b, -1);
      left += w;
    }
  }
  return out;
}

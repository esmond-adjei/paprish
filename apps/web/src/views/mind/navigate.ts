import type { GraphIndex } from "@/lib/graph";
import type { MindLayout, Placed } from "./layout";

export type Direction = "left" | "right" | "up" | "down";

const VEC: Record<Direction, [number, number]> = {
  left: [-1, 0],
  right: [1, 0],
  up: [0, -1],
  down: [0, 1],
};

const centre = (p: Placed) => [p.x + p.w / 2, p.y + p.h / 2] as const;

/** Visible nodes one step away: tree parent, children and siblings, plus any relation. */
export function neighbourhood(index: GraphIndex, layout: MindLayout, id: string): Placed[] {
  const self = layout.placed.get(id);
  const ids = new Set<string>();
  for (const [a, b] of layout.links) {
    if (a === id) ids.add(b);
    if (b === id) ids.add(a);
    if (self?.parent && a === self.parent) ids.add(b);
  }
  for (const e of index.edgesOf.get(id) ?? []) ids.add(e.source === id ? e.target : e.source);
  ids.delete(id);
  return [...ids].flatMap((x) => {
    const p = layout.placed.get(x);
    return p ? [p] : [];
  });
}

/** The neighbour that best continues in `dir`: far along it, little off to the side. */
export function step(
  index: GraphIndex,
  layout: MindLayout,
  from: string,
  dir: Direction,
): string | null {
  const self = layout.placed.get(from);
  if (!self) return null;
  const [sx, sy] = centre(self);
  const [dx, dy] = VEC[dir];
  let best: string | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const p of neighbourhood(index, layout, from)) {
    const [px, py] = centre(p);
    const along = (px - sx) * dx + (py - sy) * dy;
    if (along <= 1) continue;
    const across = Math.abs((px - sx) * dy - (py - sy) * dx);
    const score = along + across * 2;
    if (score < bestScore) {
      bestScore = score;
      best = p.id;
    }
  }
  return best;
}

/** Visible nodes from most to least important, for Tab. */
export function importanceOrder(index: GraphIndex, layout: MindLayout): string[] {
  return [...layout.placed.keys()].sort((a, b) => {
    const d = (index.byId.get(b)?.importance ?? 0) - (index.byId.get(a)?.importance ?? 0);
    return d !== 0 ? d : a.localeCompare(b);
  });
}

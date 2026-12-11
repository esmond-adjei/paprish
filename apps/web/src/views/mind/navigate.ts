import type { GraphIndex } from "@/lib/graph";
import type { MindLayout, Placed } from "./layout";

export type Direction = "left" | "right" | "up" | "down";

const centre = (p: Placed) => [p.x + p.w / 2, p.y + p.h / 2] as const;

/**
 * Mind-map arrow keys: toward the centre goes to the parent, away from it to the nearest child,
 * up and down move between siblings on the same side.
 */
export function step(
  _index: GraphIndex,
  layout: MindLayout,
  from: string,
  dir: Direction,
): string | null {
  const self = layout.placed.get(from);
  if (!self) return null;
  const [, sy] = centre(self);
  const kids = layout.links
    .filter(([a]) => a === from)
    .flatMap(([, b]) => layout.placed.get(b) ?? []);
  const nearest = (list: Placed[]) =>
    list.reduce<Placed | null>(
      (best, p) =>
        !best || Math.abs(centre(p)[1] - sy) < Math.abs(centre(best)[1] - sy) ? p : best,
      null,
    )?.id ?? null;

  if (dir === "left" || dir === "right") {
    const outward = dir === "right" ? 1 : -1;
    if (self.side === 0) return nearest(kids.filter((k) => k.side === outward));
    return self.side === outward ? nearest(kids) : self.parent;
  }
  if (!self.parent) return null;
  const siblings = layout.links
    .filter(([a]) => a === self.parent)
    .flatMap(([, b]) => layout.placed.get(b) ?? [])
    .filter((p) => p.side === self.side)
    .sort((a, b) => a.y - b.y);
  const at = siblings.findIndex((p) => p.id === from);
  return siblings[at + (dir === "down" ? 1 : -1)]?.id ?? null;
}

/** Visible nodes from most to least important, for Tab. */
export function importanceOrder(index: GraphIndex, layout: MindLayout): string[] {
  return [...layout.placed.keys()].sort((a, b) => {
    const d = (index.byId.get(b)?.importance ?? 0) - (index.byId.get(a)?.importance ?? 0);
    return d !== 0 ? d : a.localeCompare(b);
  });
}

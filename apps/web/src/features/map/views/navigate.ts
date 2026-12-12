import type { Direction } from "./mind/navigate";
import type { Placed, ViewLayout } from "./types";

const centre = (p: Placed) => [p.x + p.w / 2, p.y + p.h / 2] as const;

/** Arrow keys outside the mind map: the nearest topic in that direction, favouring a straight line. */
export function spatialStep(layout: ViewLayout, from: string, dir: Direction): string | null {
  const self = layout.placed.get(from);
  if (!self) return null;
  const [sx, sy] = centre(self);
  const ax = dir === "left" ? -1 : dir === "right" ? 1 : 0;
  const ay = dir === "up" ? -1 : dir === "down" ? 1 : 0;
  let best: string | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const p of layout.placed.values()) {
    if (p.id === from) continue;
    const [px, py] = centre(p);
    const along = (px - sx) * ax + (py - sy) * ay;
    if (along <= 1) continue;
    const across = Math.abs((px - sx) * ay - (py - sy) * ax);
    const score = along + across * 2.5;
    if (score < bestScore) {
      bestScore = score;
      best = p.id;
    }
  }
  return best;
}

/** In the depth stack: up to the parent's floor, down to the first child, sideways along the floor. */
export function stackStep(layout: ViewLayout, from: string, dir: Direction): string | null {
  const here = layout.placed.get(from);
  if (!here) return null;
  if (dir === "up") return here.parent;
  if (dir === "down") return layout.links.find(([a]) => a === from)?.[1] ?? null;
  const floor = [...layout.placed.values()].filter((p) => p.depth === here.depth);
  const at = floor.findIndex((p) => p.id === from);
  return floor[at + (dir === "right" ? 1 : -1)]?.id ?? null;
}

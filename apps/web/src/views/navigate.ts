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

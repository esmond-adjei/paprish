import type { Placed } from "@/features/map/views/types";

const CELL = 512;

/** Uniform grid over card rects in layout space (y down); a lookup touches one cell. */
export class PickIndex {
  private cells = new Map<string, Placed[]>();

  constructor(items: Iterable<Placed>) {
    for (const r of items) {
      for (let cx = Math.floor(r.x / CELL); cx <= Math.floor((r.x + r.w) / CELL); cx++) {
        for (let cy = Math.floor(r.y / CELL); cy <= Math.floor((r.y + r.h) / CELL); cy++) {
          const key = `${cx},${cy}`;
          const list = this.cells.get(key);
          if (list) list.push(r);
          else this.cells.set(key, [r]);
        }
      }
    }
  }

  /** Topic under the point, or with a radius the nearest topic box within it. */
  hit(x: number, y: number, radius = 0): Placed | null {
    if (radius > 0) {
      let best: Placed | null = null;
      let bestD = radius * radius + 1e-9;
      const span = Math.ceil(radius / CELL) + 1;
      const cx0 = Math.floor(x / CELL);
      const cy0 = Math.floor(y / CELL);
      for (let cx = cx0 - span; cx <= cx0 + span; cx++) {
        for (let cy = cy0 - span; cy <= cy0 + span; cy++) {
          for (const r of this.cells.get(`${cx},${cy}`) ?? []) {
            const dx = Math.max(r.x - x, 0, x - r.x - r.w);
            const dy = Math.max(r.y - y, 0, y - r.y - r.h);
            const d = dx * dx + dy * dy;
            if (d < bestD) {
              bestD = d;
              best = r;
            }
          }
        }
      }
      return best;
    }
    for (const r of this.cells.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`) ?? []) {
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r;
    }
    return null;
  }
}

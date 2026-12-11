import { type Item, textWidth } from "./engine/text";

const CELL = 96;
const PAD = 4;

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  owner?: string;
}

export interface Label {
  item: Item;
  priority: number;
  owner: string;
}

/** Screen box of a screen-constant label, in pixels with y down. */
export function labelBox(it: Item, zoom: number): Box {
  const w = textWidth(it.font, it.size, it.text);
  const h = it.size * it.lineHeight;
  const x = it.x * zoom + it.nudge[0];
  const y = it.y * zoom - it.nudge[1];
  const x0 = it.anchorX === "left" ? x : it.anchorX === "right" ? x - w : x - w / 2;
  const y0 = it.anchorY === "top" ? y : it.anchorY === "bottom" ? y - h : y - h / 2;
  return { x0: x0 - PAD, y0: y0 - PAD, x1: x0 + w + PAD, y1: y0 + h + PAD };
}

/** Keeps the highest-priority labels that overlap neither a kept label nor another node's dot. */
export function declutter(labels: Label[], zoom: number, dots: Box[] = []): Item[] {
  const grid = new Map<string, Box[]>();
  const insert = (b: Box) => {
    for (let cx = Math.floor(b.x0 / CELL); cx <= Math.floor(b.x1 / CELL); cx++) {
      for (let cy = Math.floor(b.y0 / CELL); cy <= Math.floor(b.y1 / CELL); cy++) {
        const key = `${cx},${cy}`;
        const list = grid.get(key);
        if (list) list.push(b);
        else grid.set(key, [b]);
      }
    }
  };
  const clashes = (b: Box, owner: string) => {
    for (let cx = Math.floor(b.x0 / CELL); cx <= Math.floor(b.x1 / CELL); cx++) {
      for (let cy = Math.floor(b.y0 / CELL); cy <= Math.floor(b.y1 / CELL); cy++) {
        for (const o of grid.get(`${cx},${cy}`) ?? []) {
          if (o.owner === owner) continue;
          if (b.x0 < o.x1 && o.x0 < b.x1 && b.y0 < o.y1 && o.y0 < b.y1) return true;
        }
      }
    }
    return false;
  };
  for (const d of dots) insert(d);
  const kept: Item[] = [];
  for (const { item, owner } of [...labels].sort((a, b) => b.priority - a.priority)) {
    const box = labelBox(item, zoom);
    if (clashes(box, owner)) continue;
    kept.push(item);
    insert(box);
  }
  return kept;
}

/** Screen box of a far-tier dot centred on a card rect in layout space. */
export function dotBox(
  r: { x: number; y: number; w: number; h: number },
  zoom: number,
  px: number,
  owner: string,
): Box {
  const cx = (r.x + r.w / 2) * zoom;
  const cy = (r.y + r.h / 2) * zoom;
  const h = px / 2;
  return { x0: cx - h, y0: cy - h, x1: cx + h, y1: cy + h, owner };
}

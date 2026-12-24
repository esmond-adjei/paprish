import type { BBox } from "@/types/library";

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const inside = (b: BBox, page: number, x: number, y: number, pad = 1) =>
  b.page === page && x >= b.x0 - pad && x <= b.x1 + pad && y >= b.y0 - pad && y <= b.y1 + pad;

/** Joins boxes on the same printed line, so a selection of many text runs becomes one bar per line. */
export function mergeLines(boxes: BBox[]): BBox[] {
  const out: BBox[] = [];
  const sorted = [...boxes].sort((a, b) => a.page - b.page || a.y0 - b.y0 || a.x0 - b.x0);
  for (const b of sorted) {
    const height = b.y1 - b.y0;
    const line = out.find((o) => {
      const overlap = Math.min(o.y1, b.y1) - Math.max(o.y0, b.y0);
      const gap = Math.max(b.x0 - o.x1, o.x0 - b.x1);
      return o.page === b.page && overlap > 0.5 * Math.min(height, o.y1 - o.y0) && gap < 2 * height;
    });
    if (line) {
      line.x0 = Math.min(line.x0, b.x0);
      line.y0 = Math.min(line.y0, b.y0);
      line.x1 = Math.max(line.x1, b.x1);
      line.y1 = Math.max(line.y1, b.y1);
    } else out.push({ ...b });
  }
  return out;
}

/** Screen rectangles on a page, in PDF points from its top left. */
export function toBoxes(rects: Rect[], page: number, frame: Rect, scale: number): BBox[] {
  return rects
    .filter((r) => r.right - r.left > 1 && r.bottom - r.top > 1)
    .map((r) => ({
      page,
      x0: (r.left - frame.left) / scale,
      y0: (r.top - frame.top) / scale,
      x1: (r.right - frame.left) / scale,
      y1: (r.bottom - frame.top) / scale,
    }));
}

/** `instanceof` fails for elements of a popped-out window, which has classes of its own. */
export const isElement = (t: EventTarget | null): t is HTMLElement =>
  t !== null && "nodeType" in t && t.nodeType === 1;

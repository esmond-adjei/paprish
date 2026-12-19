import { readFileSync, writeFileSync } from "node:fs";

export interface Bounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized?: boolean;
}

export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

const DEFAULT: Bounds = { width: 1400, height: 900 };
// The part of the top bar that must be on screen so the window can be dragged.
const GRIP = { width: 100, height: 40 };

export function readBounds(file: string): Bounds {
  try {
    const saved = JSON.parse(readFileSync(file, "utf8")) as Partial<Bounds>;
    return typeof saved.width === "number" && typeof saved.height === "number"
      ? { ...DEFAULT, ...saved }
      : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

export function writeBounds(file: string, bounds: Bounds): void {
  writeFileSync(file, JSON.stringify(bounds));
}

/** Saved bounds fitted to the screens: the position is kept only if the top bar can be reached; `areas[0]` is the primary. */
export function place(b: Bounds, areas: Area[]): Bounds {
  const { x, y } = b;
  const reachable =
    x === undefined || y === undefined
      ? undefined
      : areas.find(
          (a) =>
            Math.min(x + b.width, a.x + a.width) - Math.max(x, a.x) >= GRIP.width &&
            y >= a.y &&
            y + GRIP.height <= a.y + a.height,
        );
  const area = reachable ?? areas[0];
  const size = {
    width: area ? Math.min(b.width, area.width) : b.width,
    height: area ? Math.min(b.height, area.height) : b.height,
  };
  return reachable ? { ...b, ...size } : { ...size, maximized: b.maximized };
}

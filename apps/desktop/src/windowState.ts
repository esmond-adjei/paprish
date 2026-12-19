import { readFileSync, writeFileSync } from "node:fs";

export interface Bounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized?: boolean;
}

const DEFAULT: Bounds = { width: 1400, height: 900 };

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

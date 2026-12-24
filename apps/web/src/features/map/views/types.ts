import type { FontId, Wrapped } from "@/features/map/canvas/engine/text";
import type { Role } from "./mind/style";

export type ViewId = "mind" | "layers" | "argument" | "citations" | "stack";

export const VIEWS: { id: ViewId; label: string; key: string }[] = [
  { id: "mind", label: "Mind map", key: "1" },
  { id: "layers", label: "Layers", key: "2" },
  { id: "argument", label: "Argument", key: "3" },
  { id: "citations", label: "Citations", key: "4" },
  { id: "stack", label: "Depth stack", key: "5" },
];

/** Height in 3D between neighbouring levels of each view, in layout units. */
export const LIFT: Record<ViewId, number> = {
  mind: 170,
  layers: 110,
  argument: 160,
  citations: 260,
  stack: 440,
};

export interface Placed {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  role: Role;
  side: -1 | 0 | 1;
  depth: number;
  parent: string | null;
  /** The node whose type colours this one: the mind map's branch, or the node itself. */
  branch: string | null;
  /** Children this node can show, open or closed. */
  kids: number;
  hiddenChildren: number;
  /** Height in 3D; 2D ignores it. */
  z?: number;
}

/** Text drawn on the page rather than in a topic: column headings and lane names. */
export interface Note {
  key: string;
  text: string;
  x: number;
  y: number;
  size: number;
  font: FontId;
  tone: "muted" | "ink";
  anchorX: "left" | "center" | "right";
  lineHeight?: number;
  z?: number;
  cut?: boolean;
}

/** A translucent floor under one level of the depth stack. */
export interface Plane {
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
}

export interface ViewLayout {
  view: ViewId;
  pivot: string;
  placed: Map<string, Placed>;
  /** Tree links, parent then child. */
  links: [parent: string, child: string][];
  width: number;
  height: number;
  /** Tree links drop down and turn right, as in an indented list. */
  elbow: boolean;
  /** Relations run mostly downward, so they leave and enter topics through top and bottom. */
  vertical: boolean;
  /** Draw every relation between shown topics, or only the selection's. */
  relations: "selection" | "all";
  notes: Note[];
  /** Straight rules in layout space: lane dividers and axes. */
  rules: [x0: number, y0: number, x1: number, y1: number][];
  planes?: Plane[];
}

/** A layout and the wrapped label of every topic in it. */
export interface Laid {
  layout: ViewLayout;
  lines: ReadonlyMap<string, Wrapped>;
}

export function bounds(placed: Iterable<Placed>, notes: readonly Note[] = []) {
  let minX = 0;
  let maxX = 0;
  let minY = 0;
  let maxY = 0;
  for (const p of placed) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x + p.w);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y + p.h);
  }
  for (const n of notes) {
    minY = Math.min(minY, n.y);
    maxY = Math.max(maxY, n.y + n.size);
  }
  return { width: maxX - minX, height: maxY - minY };
}

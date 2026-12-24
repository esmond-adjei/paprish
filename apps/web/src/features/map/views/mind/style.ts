import { type FontId, textWidth, wrapLines } from "@/features/map/canvas/engine/text";
import type { GraphIndex } from "@/lib/graph";
import { plainMath } from "@/lib/math";

export type Role = "central" | "main" | "sub";

export interface RoleStyle {
  font: FontId;
  size: number;
  lineHeight: number;
  padX: number;
  padY: number;
  maxWidth: number;
  maxLines: number;
  radius: number;
}

/** XMind-like topics: a filled central topic, filled main topics, and subtopics as text on an underline. */
export const ROLES: Record<Role, RoleStyle> = {
  central: {
    font: "sansMedium",
    size: 22,
    lineHeight: 1.25,
    padX: 24,
    padY: 16,
    maxWidth: 300,
    maxLines: 4,
    radius: 14,
  },
  main: {
    font: "sansMedium",
    size: 16,
    lineHeight: 1.3,
    padX: 14,
    padY: 9,
    maxWidth: 220,
    maxLines: 3,
    radius: 8,
  },
  sub: {
    font: "sans",
    size: 14,
    lineHeight: 1.35,
    padX: 4,
    padY: 5,
    maxWidth: 250,
    maxLines: 3,
    radius: 5,
  },
};

export const roleOf = (depth: number): Role =>
  depth === 0 ? "central" : depth === 1 ? "main" : "sub";

/** Room kept at the end of a node for its contribution dot. */
export const DOT_ROOM = 12;
export const UNDERLINE = 2;

export interface NodeBox {
  w: number;
  h: number;
  lines: string[];
  cut: boolean;
}

export function measureNode(label: string, role: Role, contribution = false): NodeBox {
  const st = ROLES[role];
  const { lines, cut } = wrapLines(plainMath(label), st.font, st.size, st.maxWidth, st.maxLines);
  const textW = Math.max(...lines.map((l) => textWidth(st.font, st.size, l)), st.size * 2);
  const w = Math.ceil(textW + st.padX * 2 + (contribution ? DOT_ROOM : 0));
  const h = Math.ceil(
    lines.length * st.size * st.lineHeight + st.padY * 2 + (role === "sub" ? UNDERLINE : 0),
  );
  return { w, h, lines, cut };
}

/** Sizes every node the mind map can show, by its depth from the pivot. */
export function measureMind(
  index: GraphIndex,
  pivot: string,
  childrenOf: (id: string) => string[],
): Map<string, NodeBox & { role: Role }> {
  const out = new Map<string, NodeBox & { role: Role }>();
  const walk = (id: string, depth: number) => {
    const n = index.byId.get(id);
    if (!n || out.has(id)) return;
    const role = roleOf(depth);
    out.set(id, { ...measureNode(n.label, role, Boolean(n.contribution)), role });
    for (const c of childrenOf(id)) walk(c, depth + 1);
  };
  walk(pivot, 0);
  return out;
}

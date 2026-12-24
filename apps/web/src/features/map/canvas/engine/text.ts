import { DOT_ROOM, ROLES } from "@/features/map/views/mind/style";
import type { Placed } from "@/features/map/views/types";
import { type NodeVisual, outAnchor } from "../scene";
import { FAR_LABEL_IMPORTANCE, tierOf } from "../tiers";

type FontId = "sans" | "sansMedium";

const FONTS: Record<FontId, string> = {
  sans: "/fonts/inter-latin-400-normal.woff",
  sansMedium: "/fonts/inter-latin-500-normal.woff",
};

// Fallback advance per em when no browser measurer is installed (tests, first frame).
const CHAR_W: Record<FontId, number> = { sans: 0.56, sansMedium: 0.58 };

type Measure = (font: FontId, size: number, text: string) => number;
let measure: Measure = (font, size, text) => text.length * size * CHAR_W[font];

export function setMeasure(m: Measure) {
  measure = m;
}

export const textWidth: Measure = (font, size, text) => measure(font, size, text);

export type { FontId };
export { FONTS };

export interface Item {
  key: string;
  anchorX: "left" | "center" | "right";
  anchorY: "top" | "middle" | "bottom";
  /** Screen-pixel offset applied to screen-constant labels. */
  nudge: [number, number];
  font: FontId;
  text: string;
  size: number;
  lineHeight: number;
  align: "left" | "center" | "right";
  color: string;
  alpha: number;
  x: number;
  y: number;
  screenConstant: boolean;
  letterSpacing: number;
  z?: number;
  cut?: boolean;
}

export interface Viewport {
  zoom: number;
  /** A 3D camera: every topic at full text, nothing culled by the 2D window. */
  depth?: boolean;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface Wrapped {
  lines: string[];
  /** Text was left off the end, so the last line is drawn fading out. */
  cut: boolean;
}

/** Greedy word wrap on measured widths. Text past the last line is cut where the line is full. */
export function wrapLines(
  text: string,
  font: FontId,
  size: number,
  maxWidth: number,
  lines: number,
): Wrapped {
  // Small margin so subpixel differences from the GPU text layout never wrap an extra line.
  const room = maxWidth * 0.97;
  const fits = (t: string) => measure(font, size, t) <= room;
  const out: string[] = [];
  let line = "";
  const words = text.split(/\s+/).filter(Boolean);
  for (const [i, word] of words.entries()) {
    const next = line ? `${line} ${word}` : word;
    if (fits(next)) {
      line = next;
      continue;
    }
    if (line && out.length < lines - 1) {
      out.push(line);
      line = "";
      if (fits(word)) {
        line = word;
        continue;
      }
    }
    let last = [line, ...words.slice(i)].filter(Boolean).join(" ");
    while (last.length > 1 && !fits(last)) last = last.slice(0, -1);
    return { lines: [...out, last.trimEnd()], cut: true };
  }
  return { lines: line ? [...out, line] : out, cut: false };
}

/** How strongly the last letters of cut text are drawn, so that it fades out. */
export const FADE = [0.7, 0.5, 0.3, 0.15];

/** Splits cut text into a whole part and its fading letters; troika can't fade within one text. */
export function fadeEnd(item: Item): Item[] {
  const lines = item.text.split("\n");
  const last = lines.pop() ?? "";
  if (!item.cut || last.length <= FADE.length) return [item];
  const width = (t: string) => measure(item.font, item.size, t);
  const from = last.length - FADE.length;
  const down =
    lines.length * item.size * item.lineHeight * { top: 1, middle: 0.5, bottom: 0 }[item.anchorY];
  const start = -width(last) * { left: 0, center: 0.5, right: 1 }[item.anchorX];
  const piece = (i: number, text: string, alpha: number): Item => {
    const dx = start + width(last.slice(0, i));
    return {
      ...item,
      key: `${item.key}~${i}`,
      text,
      alpha,
      anchorX: "left",
      align: "left",
      x: item.screenConstant ? item.x : item.x + dx,
      y: item.screenConstant ? item.y : item.y + down,
      nudge: item.screenConstant ? [item.nudge[0] + dx, item.nudge[1] - down] : item.nudge,
    };
  };
  return [
    ...(lines.length ? [{ ...item, text: lines.join("\n") }] : []),
    piece(0, last.slice(0, from), item.alpha),
    ...FADE.map((a, i) => piece(from + i, last.charAt(from + i), item.alpha * a)),
  ];
}

export const FAR_LABEL_PX = 13;

/** Text for one node. Map tier: its wrapped lines inside the node. Far tier: a decluttered screen-size label. */
export function nodeItems(v: NodeVisual, rect: Placed, zoom: number): Omit<Item, "key">[] {
  const st = ROLES[rect.role];
  if (tierOf(zoom) === "far") {
    if (rect.role === "sub" && v.importance < FAR_LABEL_IMPORTANCE && !v.selected) return [];
    const side = rect.side === -1 ? -1 : 1;
    const central = rect.role === "central";
    const far = wrapLines(v.lines.join(" "), "sansMedium", FAR_LABEL_PX, 240, 1);
    const [ax, ay] = central ? [rect.x + rect.w / 2, rect.y] : outAnchor(rect, side);
    return [
      {
        font: central ? "sansMedium" : rect.role === "main" ? "sansMedium" : "sans",
        text: far.lines.join(" "),
        cut: v.cut || far.cut,
        size: FAR_LABEL_PX,
        lineHeight: 1.2,
        color: v.farText,
        alpha: v.alpha,
        x: ax,
        y: ay,
        screenConstant: true,
        letterSpacing: 0,
        anchorX: central ? "center" : side === 1 ? "left" : "right",
        anchorY: central ? "bottom" : "middle",
        align: "left",
        nudge: central ? [0, 6] : [side * 8, 0],
      },
    ];
  }
  const centred = rect.role !== "sub";
  return [
    {
      font: st.font,
      text: v.lines.join("\n"),
      cut: v.cut,
      size: st.size,
      lineHeight: st.lineHeight,
      color: v.text,
      alpha: v.alpha,
      x: centred ? rect.x + (rect.w - (v.contribution ? DOT_ROOM : 0)) / 2 : rect.x + st.padX,
      y: rect.y + st.padY,
      screenConstant: false,
      letterSpacing: 0,
      anchorX: centred ? "center" : "left",
      anchorY: "top",
      align: centred ? "center" : "left",
      nudge: [0, 0],
    },
  ];
}

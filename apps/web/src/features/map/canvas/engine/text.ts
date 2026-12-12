import { DOT_ROOM, ROLES } from "@/features/map/views/mind/style";
import type { Placed } from "@/features/map/views/types";
import { type NodeVisual, outAnchor } from "../scene";
import { FAR_LABEL_IMPORTANCE, tierOf } from "../tiers";

type FontId = "sans" | "sansMedium" | "mono" | "serif";

const FONTS: Record<FontId, string> = {
  sans: "/fonts/inter-latin-400-normal.woff",
  sansMedium: "/fonts/inter-latin-500-normal.woff",
  mono: "/fonts/ibm-plex-mono-latin-400-normal.woff",
  serif: "/fonts/source-serif-4-latin-400-normal.woff",
};

// Fallback advance per em when no browser measurer is installed (tests, first frame).
const CHAR_W: Record<FontId, number> = { sans: 0.56, sansMedium: 0.58, mono: 0.62, serif: 0.5 };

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

/** Greedy word wrap on measured widths. The last line ends in an ellipsis at a word boundary on overflow. */
export function wrapLines(
  text: string,
  font: FontId,
  size: number,
  maxWidth: number,
  lines: number,
  letterSpacing = 0,
): string[] {
  // Small margin so subpixel differences from the GPU text layout never wrap an extra line.
  const room = maxWidth * 0.97;
  const width = (t: string) => measure(font, size, t) + t.length * letterSpacing * size;
  const fits = (t: string) => width(t) <= room;
  const hardCut = (word: string) => {
    let w = word;
    while (w.length > 1 && !fits(w)) w = w.slice(0, -1);
    return w;
  };
  const out: string[] = [];
  let line = "";
  let last: string | null = null;
  for (const raw of text.split(/\s+/).filter(Boolean)) {
    const word = fits(raw) ? raw : hardCut(raw);
    const next = line ? `${line} ${word}` : word;
    if (!fits(next)) {
      out.push(line);
      line = word;
      if (out.length === lines) {
        last = out.pop() ?? "";
        break;
      }
    } else {
      line = next;
    }
    if (word !== raw) {
      last = line;
      break;
    }
  }
  if (last === null) return line ? [...out, line] : out;
  while (!fits(`${last}…`) && last.includes(" ")) last = last.slice(0, last.lastIndexOf(" "));
  while (!fits(`${last}…`) && last.length > 1) last = last.slice(0, -1);
  return [...out, `${last.replace(/[\s,.;:]+$/, "")}…`];
}

export const truncate = (...args: Parameters<typeof wrapLines>) => wrapLines(...args).join(" ");

export const FAR_LABEL_PX = 13;

/** Text for one node. Map tier: its wrapped lines inside the node. Far tier: a decluttered screen-size label. */
export function nodeItems(v: NodeVisual, rect: Placed, zoom: number): Omit<Item, "key">[] {
  const st = ROLES[rect.role];
  if (tierOf(zoom) === "far") {
    if (rect.role === "sub" && v.importance < FAR_LABEL_IMPORTANCE && !v.selected) return [];
    const side = rect.side === -1 ? -1 : 1;
    const central = rect.role === "central";
    const [ax, ay] = central ? [rect.x + rect.w / 2, rect.y] : outAnchor(rect, side);
    return [
      {
        font: central ? "sansMedium" : rect.role === "main" ? "sansMedium" : "sans",
        text: truncate(v.lines.join(" "), "sansMedium", FAR_LABEL_PX, 240, 1),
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

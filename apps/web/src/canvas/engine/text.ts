import type { GraphIndex } from "@/lib/graph";
import { TYPE_LABEL } from "@/lib/graph";
import type { NodeVisual } from "../scene";
import { FAR_LABEL_IMPORTANCE, midLabelSize, tierOf } from "../tiers";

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

const PAD = 12;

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
  maxWidth: number;
  maxLines: number;
  color: string;
  alpha: number;
  x: number;
  y: number;
  screenConstant: boolean;
  letterSpacing: number;
}

export interface Viewport {
  zoom: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** Greedy word wrap on measured widths; ends with an ellipsis at a word boundary when it overflows. */
export function truncate(
  text: string,
  font: FontId,
  size: number,
  maxWidth: number,
  lines: number,
  letterSpacing = 0,
): string {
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
  if (last === null) return [...out, line].join(" ");
  while (!fits(`${last}…`) && last.includes(" ")) last = last.slice(0, last.lastIndexOf(" "));
  while (!fits(`${last}…`) && last.length > 1) last = last.slice(0, -1);
  return [...out, `${last.replace(/[\s,.;:]+$/, "")}…`].join(" ");
}

/** What text a card shows at each tier. Positions are in layout space, y down. */
export function cardItems(
  v: NodeVisual,
  rect: { x: number; y: number; w: number; h: number },
  index: GraphIndex,
  zoom: number,
): Omit<Item, "key">[] {
  type Part = Omit<Item, "key">;
  const n = index.byId.get(v.id);
  if (!n) return [];
  const tier = tierOf(zoom);
  const out: Part[] = [];
  const inner = rect.w - PAD * 2 - (v.contribution ? 16 : 0);
  const add = (
    font: FontId,
    text: string,
    size: number,
    top: number,
    lines: number,
    color: string,
    extra: Partial<Item> = {},
  ) => {
    if (!text) return;
    out.push({
      font,
      text: truncate(text, font, size, inner, lines, extra.letterSpacing ?? 0),
      size,
      lineHeight: font === "mono" ? 1.2 : 1.28,
      maxWidth: inner,
      maxLines: lines,
      color,
      alpha: v.alpha,
      x: rect.x + PAD,
      y: rect.y + top,
      screenConstant: false,
      letterSpacing: 0,
      anchorX: "left",
      anchorY: "top",
      nudge: [0, 0],
      ...extra,
    });
  };
  const eyebrow = (size: number, top: number) => {
    let tag = TYPE_LABEL[n.type].toUpperCase();
    if (n.verification?.status === "partial") tag += "  PARTIAL";
    add("mono", tag, size, top, 1, v.textMuted, { letterSpacing: 0.06 });
  };

  if (tier === "far") {
    if (n.importance < FAR_LABEL_IMPORTANCE && !v.selected) return [];
    const leaf = v.rect.side !== 0 && !v.hasVisibleChildren;
    // Leaves label outward, beside the dot; inner nodes label above it, clear of their edges.
    const anchorX = leaf ? (v.rect.side < 0 ? "right" : "left") : "center";
    out.push({
      font: "sansMedium",
      text: truncate(n.label, "sansMedium", 13, 240, 1),
      size: 13,
      lineHeight: 1.2,
      maxWidth: 260,
      maxLines: 1,
      color: v.selected ? v.stroke : v.text,
      alpha: v.alpha,
      x: rect.x + rect.w / 2,
      y: rect.y + rect.h / 2,
      screenConstant: true,
      letterSpacing: 0,
      anchorX,
      anchorY: leaf ? "middle" : "bottom",
      nudge: leaf ? [v.rect.side * 10, 0] : [0, 9],
    });
    return out;
  }

  if (v.group) {
    const size = tier === "mid" ? Math.min(midLabelSize(zoom), 26) : tier === "near" ? 12 : 10;
    const text = n.label.toUpperCase();
    const lines = measure("mono", size, text) + text.length * 0.04 * size > inner * 0.97 ? 2 : 1;
    const top = (rect.h - size * 1.2 * lines) / 2;
    add("mono", text, size, top, lines, v.text, { letterSpacing: 0.04 });
  } else if (tier === "mid") {
    const size = midLabelSize(zoom);
    const withEyebrow = size <= 12;
    if (withEyebrow) eyebrow(11, 10);
    const top = withEyebrow ? 28 : PAD;
    const reserve = v.rect.hiddenChildren > 0 ? 24 : 8;
    const lines = Math.max(1, Math.floor((rect.h - top - reserve) / (size * 1.28)));
    add("sansMedium", n.label, size, top, lines, v.text);
  } else if (tier === "near") {
    eyebrow(8.5, 10);
    add("sansMedium", n.label, 11, 23, 2, v.text);
    add("sans", n.summary ?? "", 8.5, 54, v.rect.hiddenChildren > 0 ? 2 : 3, v.textMuted);
  } else {
    eyebrow(6, 8);
    add("sansMedium", n.label, 9, 17, 2, v.text);
    add("sans", n.summary ?? "", 6, 42, 2, v.textMuted);
    const span = n.spans?.[0];
    if (span) {
      const lines = v.rect.hiddenChildren > 0 ? 3 : 4;
      add("serif", `\u201c${span.quote}\u201d`, 5.5, 62, lines, v.text, { alpha: v.alpha * 0.85 });
    }
  }

  const hidden = v.rect.hiddenChildren;
  if (hidden > 0) {
    const size = tier === "mid" ? Math.max(10, midLabelSize(zoom) * 0.6) : tier === "near" ? 8 : 6;
    const badge = `+${hidden}`;
    out.push({
      font: "mono",
      text: badge,
      size,
      lineHeight: 1.2,
      maxWidth: 80,
      maxLines: 1,
      color: v.textMuted,
      alpha: v.alpha,
      x: rect.x + rect.w - PAD - measure("mono", size, badge),
      y: rect.y + rect.h - size * 1.2 - 6,
      screenConstant: false,
      letterSpacing: 0,
      anchorX: "left",
      anchorY: "top",
      nudge: [0, 0],
    });
  }
  return out;
}

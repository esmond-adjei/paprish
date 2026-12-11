export interface Palette {
  page: string;
  surface: string;
  subtle: string;
  hover: string;
  line: string;
  lineStrong: string;
  icon: string;
  muted: string;
  body: string;
  emphasis: string;
  ink: string;
  accent: string;
  accentPale: string;
  onAccent: string;
}

const VARS: Record<keyof Palette, string> = {
  page: "--g1",
  surface: "--g2",
  subtle: "--g3",
  hover: "--g4",
  line: "--g5",
  lineStrong: "--g6",
  icon: "--g7",
  muted: "--g8",
  body: "--g9",
  emphasis: "--g10",
  ink: "--g11",
  accent: "--accent",
  accentPale: "--accent-pale",
  onAccent: "--on-accent",
};

/** The canvas reads the same CSS tokens as the DOM, so one stylesheet themes both. */
export function readPalette(el: Element = document.documentElement): Palette {
  const css = getComputedStyle(el);
  const out = {} as Palette;
  for (const [key, v] of Object.entries(VARS) as [keyof Palette, string][]) {
    out[key] = css.getPropertyValue(v).trim() || "#888888";
  }
  return out;
}

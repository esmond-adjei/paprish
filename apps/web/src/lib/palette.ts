import type { NodeType } from "@/types/papergraph";

export const BRANCHES = [
  "question",
  "claim",
  "method",
  "result",
  "limitation",
  "definition",
  "other",
] as const;
export type BranchKey = (typeof BRANCHES)[number];

export interface BranchColour {
  line: string;
  fill: string;
}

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
  onBranch: string;
  branch: Record<BranchKey, BranchColour>;
  /** How round topics are, from the Look setting: 0 square, 1 as designed. */
  corner?: number;
}

const BRANCH_OF: Partial<Record<NodeType, BranchKey>> = {
  question: "question",
  claim: "claim",
  method: "method",
  result: "result",
  figure: "result",
  limitation: "limitation",
  definition: "definition",
};

/** A highlight colour, set per page colour in globals.css. */
export const ink = (key: string) => `var(--hl-${key})`;

export const branchKey = (type: NodeType | undefined): BranchKey =>
  (type && BRANCH_OF[type]) || "other";

/** CSS colour for a branch, for DOM code that wants the same hue as the canvas. */
export const branchVar = (key: BranchKey, part: "line" | "fill" = "line") =>
  `var(--b-${key}-${part})`;

/** A branch's hue for a small solid icon, deepened to stay readable on light rows. */
export const branchTint = (key: BranchKey) =>
  `color-mix(in srgb, ${branchVar(key)} var(--kind-mix), ${branchVar(key, "fill")})`;

const VARS = {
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
  onBranch: "--b-on",
} as const;

/** The canvas reads the same CSS tokens as the DOM, so one stylesheet themes both. */
export function readPalette(el: Element = document.documentElement): Palette {
  const css = getComputedStyle(el);
  const get = (v: string) => css.getPropertyValue(v).trim() || "#888888";
  const out = {} as Omit<Palette, "branch">;
  for (const [key, v] of Object.entries(VARS) as [keyof typeof VARS, string][]) out[key] = get(v);
  const branch = {} as Palette["branch"];
  for (const b of BRANCHES) branch[b] = { line: get(`--b-${b}-line`), fill: get(`--b-${b}-fill`) };
  const corner = Number.parseFloat(css.getPropertyValue("--corner-scale"));
  return { ...out, branch, corner: Number.isFinite(corner) ? corner : 1 };
}

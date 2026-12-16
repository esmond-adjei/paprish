import { create } from "zustand";

export type Corners = "sharp" | "soft" | "round";
export type Typeface = "inter" | "serif" | "mono" | "system";
export type Accent = "cobalt" | "teal" | "rose" | "amber" | "violet" | "graphite";
export type Tint = "neutral" | "paper" | "slate";
export type Motion = "full" | "calm";

export interface Look {
  corners: Corners;
  font: Typeface;
  accent: Accent;
  tint: Tint;
  motion: Motion;
}

export const DEFAULT_LOOK: Look = {
  corners: "soft",
  font: "inter",
  accent: "cobalt",
  tint: "neutral",
  motion: "full",
};

export const LOOK_KEY = "paprish.look";

const CHOICES: { [K in keyof Look]: readonly Look[K][] } = {
  corners: ["sharp", "soft", "round"],
  font: ["inter", "serif", "mono", "system"],
  accent: ["cobalt", "teal", "rose", "amber", "violet", "graphite"],
  tint: ["neutral", "paper", "slate"],
  motion: ["full", "calm"],
};

export const PRESETS: { name: string; blurb: string; look: Look }[] = [
  { name: "Studio", blurb: "The default: Inter, cobalt accent", look: DEFAULT_LOOK },
  {
    name: "Archive",
    blurb: "Serif on warm paper, square corners",
    look: { corners: "sharp", font: "serif", accent: "amber", tint: "paper", motion: "full" },
  },
  {
    name: "Terminal",
    blurb: "Monospace, slate and teal",
    look: { corners: "sharp", font: "mono", accent: "teal", tint: "slate", motion: "calm" },
  },
  {
    name: "Bloom",
    blurb: "Rounded corners, rose accent",
    look: { corners: "round", font: "inter", accent: "rose", tint: "neutral", motion: "full" },
  },
  {
    name: "Ink",
    blurb: "Serif, graphite accent, less motion",
    look: { corners: "soft", font: "serif", accent: "graphite", tint: "paper", motion: "calm" },
  },
];

/** Keeps only known values, so a stale or hand-edited save never breaks the page. */
export function parseLook(raw: string | null): Look {
  let saved: Partial<Record<keyof Look, unknown>> = {};
  try {
    saved = raw ? JSON.parse(raw) : {};
  } catch {}
  const out = { ...DEFAULT_LOOK };
  for (const key of Object.keys(CHOICES) as (keyof Look)[]) {
    const v = saved?.[key];
    if ((CHOICES[key] as readonly unknown[]).includes(v)) (out as Record<string, unknown>)[key] = v;
  }
  return out;
}

/** Every attribute, defaults included, for a preview that must not inherit the page's own look. */
export function previewAttrs(look: Look): Record<string, string> {
  return Object.fromEntries(Object.entries(look).map(([k, v]) => [`data-${k}`, v]));
}

const apply = (look: Look) => {
  const root = document.documentElement;
  for (const key of Object.keys(DEFAULT_LOOK) as (keyof Look)[]) {
    if (look[key] === DEFAULT_LOOK[key]) delete root.dataset[key];
    else root.dataset[key] = look[key];
  }
};

/** A random look from the choices, never the one already in use. */
export function surprise(current: Look, random = Math.random): Look {
  for (;;) {
    const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)] as T;
    const look: Look = {
      corners: pick(CHOICES.corners),
      font: pick(CHOICES.font),
      accent: pick(CHOICES.accent),
      tint: pick(CHOICES.tint),
      motion: current.motion,
    };
    if (JSON.stringify(look) !== JSON.stringify(current)) return look;
  }
}

interface LookState {
  look: Look;
  set: (change: Partial<Look>) => void;
  load: () => void;
}

export const useLook = create<LookState>()((set, get) => ({
  look: DEFAULT_LOOK,
  set: (change) => {
    const look = { ...get().look, ...change };
    localStorage.setItem(LOOK_KEY, JSON.stringify(look));
    apply(look);
    set({ look });
  },
  load: () => {
    const look = parseLook(localStorage.getItem(LOOK_KEY));
    apply(look);
    set({ look });
  },
}));

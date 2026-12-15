import { create } from "zustand";
import { api, explain } from "@/lib/api";
import { notify } from "@/stores/notices";
import type { Lens } from "@/types/library";
import type { PaperGraph } from "@/types/papergraph";

export const LENS_KEY = "paprish.lens";

export type Wording = "map" | Lens["kind"];

export const WORDINGS: { id: Wording; label: string; about: string }[] = [
  { id: "map", label: "As the map words it", about: "Clear names, some of the field's terms" },
  { id: "newcomer", label: "Plain words", about: "For a reader new to the field" },
  { id: "expert", label: "Expert terms", about: "The paper's own names and numbers, terse" },
];

type Held = Lens | "making";

interface LensState {
  wording: Wording;
  byMap: Record<string, Held>;
  setWording: (w: Wording) => void;
  /** Reads the saved choice, after hydration so the first render matches the server's. */
  load: () => void;
  /** Loads the reworded map, asking the model for it the first time. */
  ensure: (paperId: string, kind: Lens["kind"], version: number) => Promise<void>;
}

export const lensKey = (paperId: string, kind: Lens["kind"], version: number) =>
  `${paperId}@${version}:${kind}`;

const known = (v: string | null): Wording =>
  WORDINGS.some((w) => w.id === v) ? (v as Wording) : "map";

export const useLens = create<LensState>((set, get) => ({
  wording: "map",
  byMap: {},
  setWording: (wording) => {
    localStorage.setItem(LENS_KEY, wording);
    set({ wording });
  },
  load: () => set({ wording: known(localStorage.getItem(LENS_KEY)) }),
  ensure: async (paperId, kind, version) => {
    const key = lensKey(paperId, kind, version);
    if (get().byMap[key]) return;
    const hold = (v: Held | null) =>
      set((s) => {
        const byMap = { ...s.byMap };
        if (v) byMap[key] = v;
        else delete byMap[key];
        return { byMap };
      });
    hold("making");
    try {
      hold(
        (await api.lens(paperId, kind, version)) ?? (await api.makeLens(paperId, kind, version)),
      );
    } catch (e) {
      hold(null);
      if (get().wording === kind) set({ wording: "map" });
      notify({ text: `Could not reword the map: ${explain(e)}` });
    }
  },
}));

/** The map in the lens's words; topics it left out keep the map's. */
export function applyLens(graph: PaperGraph, lens: Lens | null | undefined): PaperGraph {
  if (!lens?.topics.length) return graph;
  const by = new Map(lens.topics.map((t) => [t.node_id, t]));
  return {
    ...graph,
    nodes: graph.nodes.map((n) => {
      const t = by.get(n.id);
      return t ? { ...n, label: t.label, summary: t.summary ?? n.summary } : n;
    }),
  };
}

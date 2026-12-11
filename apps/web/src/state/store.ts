import { create } from "zustand";

export type ThemeChoice = "system" | "light" | "dark";
export type ViewId = "mind" | "layers" | "argument" | "citations";

export interface MapState {
  graphKey: string | null;
  view: ViewId;
  selected: string[];
  hovered: string | null;
  collapsed: Set<string>;
  hideFailed: boolean;
  /** Draw every relation, not only the selection's; used by the benchmark. */
  allEdges: boolean;
  inspectorOpen: boolean;
  theme: ThemeChoice;
  /** Bumped to ask the camera to fly to the primary selection. */
  flyTick: number;
  inspectorFocusTick: number;
  zoom: number;
  load: (graphKey: string, collapsed: Set<string>, opts?: { allEdges?: boolean }) => void;
  select: (id: string | null, opts?: { additive?: boolean; fly?: boolean }) => void;
  hover: (id: string | null) => void;
  toggleCollapsed: (id: string) => void;
  expand: (ids: Iterable<string>) => void;
  resetCollapsed: (ids: Set<string>) => void;
  setInspector: (open: boolean) => void;
  focusInspector: () => void;
  setTheme: (theme: ThemeChoice) => void;
  setHideFailed: (hide: boolean) => void;
  setZoom: (zoom: number) => void;
}

export const useMap = create<MapState>()((set) => ({
  graphKey: null,
  view: "mind",
  selected: [],
  hovered: null,
  collapsed: new Set(),
  hideFailed: true,
  allEdges: false,
  inspectorOpen: true,
  theme: "system",
  flyTick: 0,
  inspectorFocusTick: 0,
  zoom: 1,
  load: (graphKey, collapsed, opts = {}) =>
    set({
      graphKey,
      collapsed,
      selected: [],
      hovered: null,
      allEdges: Boolean(opts.allEdges),
      hideFailed: !opts.allEdges,
    }),
  select: (id, opts = {}) =>
    set((s) => {
      if (id === null) return { selected: [] };
      const selected = opts.additive
        ? s.selected.includes(id)
          ? s.selected.filter((x) => x !== id)
          : [...s.selected, id]
        : [id];
      return { selected, inspectorOpen: true, flyTick: opts.fly ? s.flyTick + 1 : s.flyTick };
    }),
  hover: (id) => set((s) => (s.hovered === id ? s : { hovered: id })),
  toggleCollapsed: (id) =>
    set((s) => {
      const collapsed = new Set(s.collapsed);
      if (collapsed.has(id)) collapsed.delete(id);
      else collapsed.add(id);
      return { collapsed };
    }),
  expand: (ids) =>
    set((s) => {
      const collapsed = new Set(s.collapsed);
      let changed = false;
      for (const id of ids) changed = collapsed.delete(id) || changed;
      return changed ? { collapsed } : s;
    }),
  resetCollapsed: (collapsed) => set({ collapsed }),
  setInspector: (inspectorOpen) => set({ inspectorOpen }),
  focusInspector: () =>
    set((s) => ({ inspectorOpen: true, inspectorFocusTick: s.inspectorFocusTick + 1 })),
  setTheme: (theme) => set({ theme }),
  setHideFailed: (hideFailed) => set({ hideFailed }),
  setZoom: (zoom) => set((s) => (s.zoom === zoom ? s : { zoom })),
}));

export const primarySelection = (s: Pick<MapState, "selected">) => s.selected.at(-1) ?? null;

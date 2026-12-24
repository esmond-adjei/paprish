import { createContext, use } from "react";
import { type StoreApi, useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { ViewId, ViewLayout } from "@/features/map/views/types";

export type Panel = "search" | "key" | null;

export const DETAILS_KEY = "paprish.map.details";
export const DOTS_KEY = "paprish.map.dots";

export interface MapState {
  graphKey: string | null;
  selected: string[];
  hovered: string | null;
  collapsed: Set<string>;
  hideFailed: boolean;
  /** Draw every relation, not only the selection's; used by the benchmark. */
  allEdges: boolean;
  outlineOpen: boolean;
  /** The details drawer opens and closes only when asked, not on every selection. */
  detailsOpen: boolean;
  panel: Panel;
  /** Bumped to ask the camera to fly to the primary selection. */
  flyTick: number;
  /** A node just opened by the user; the workspace frames it with its children once laid out. */
  framing: string | null;
  /** The layout to leave behind: the next one is shown whole. */
  refitFrom: ViewLayout | null;
  inspectorFocusTick: number;
  zoom: number;
  view: ViewId;
  /** Perspective camera you orbit; the depth stack exists only here. */
  threeD: boolean;
  /** The 3D camera turns slowly around the map, for show. */
  spin: boolean;
  /** A dot grid behind the map that pans and zooms with it. */
  dots: boolean;
  /** Draws each topic as strongly as the reader remembers it. */
  memory: boolean;
  /** The map's current layout, for panels that show map details outside the map. */
  layout: ViewLayout | null;
  /** Each topic's parent on the current map. */
  parents: ReadonlyMap<string, string>;
  load: (graphKey: string, collapsed: Set<string>, opts?: { allEdges?: boolean }) => void;
  select: (id: string | null, opts?: { additive?: boolean; fly?: boolean }) => void;
  hover: (id: string | null) => void;
  toggleCollapsed: (id: string) => void;
  expand: (ids: Iterable<string>) => void;
  frameBranch: (id: string | null) => void;
  resetCollapsed: (ids: Set<string>) => void;
  /** The same, then shows the whole map. */
  refold: (ids: Set<string>) => void;
  focusInspector: () => void;
  setOutline: (open: boolean) => void;
  setDetails: (open: boolean) => void;
  setPanel: (panel: Panel) => void;
  setHideFailed: (hide: boolean) => void;
  setZoom: (zoom: number) => void;
  setView: (view: ViewId) => void;
  setThreeD: (on: boolean) => void;
  setSpin: (on: boolean) => void;
  setDots: (on: boolean) => void;
  setMemory: (on: boolean) => void;
}

export type MapStore = StoreApi<MapState>;

/** The map opens whatever hides the selection, so when topics close, what was selected inside them gives way to the closed topic. */
function lifted(s: MapState, collapsed: ReadonlySet<string>): string[] {
  const shown = (id: string) => {
    let at = id;
    for (let p = s.parents.get(id); p !== undefined; p = s.parents.get(p))
      if (collapsed.has(p)) at = p;
    return at;
  };
  return [...new Set(s.selected.map(shown))];
}

/** One map's state; each open paper has its own, so papers kept open in the background never share a selection. */
export const createMapStore = (): MapStore =>
  createStore<MapState>()((set) => ({
    graphKey: null,
    view: "mind",
    threeD: false,
    spin: false,
    dots: false,
    memory: false,
    layout: null,
    parents: new Map(),
    selected: [],
    hovered: null,
    collapsed: new Set(),
    hideFailed: true,
    allEdges: false,
    outlineOpen: false,
    detailsOpen: false,
    panel: null,
    flyTick: 0,
    framing: null,
    refitFrom: null,
    inspectorFocusTick: 0,
    zoom: 1,
    load: (graphKey, collapsed, opts = {}) =>
      set({
        graphKey,
        collapsed,
        selected: [],
        hovered: null,
        framing: null,
        refitFrom: null,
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
        return { selected, flyTick: opts.fly ? s.flyTick + 1 : s.flyTick };
      }),
    hover: (id) => set((s) => (s.hovered === id ? s : { hovered: id })),
    toggleCollapsed: (id) =>
      set((s) => {
        const collapsed = new Set(s.collapsed);
        if (collapsed.delete(id)) return { collapsed };
        collapsed.add(id);
        return { collapsed, selected: lifted(s, collapsed) };
      }),
    expand: (ids) =>
      set((s) => {
        const collapsed = new Set(s.collapsed);
        let changed = false;
        for (const id of ids) changed = collapsed.delete(id) || changed;
        return changed ? { collapsed } : s;
      }),
    frameBranch: (framing) => set({ framing }),
    resetCollapsed: (collapsed) => set((s) => ({ collapsed, selected: lifted(s, collapsed) })),
    refold: (collapsed) =>
      set((s) => ({
        collapsed,
        selected: lifted(s, collapsed),
        framing: null,
        refitFrom: s.layout,
      })),
    focusInspector: () => {
      localStorage.setItem(DETAILS_KEY, "1");
      set((s) => ({ detailsOpen: true, inspectorFocusTick: s.inspectorFocusTick + 1 }));
    },
    setDetails: (detailsOpen) => {
      localStorage.setItem(DETAILS_KEY, detailsOpen ? "1" : "0");
      set({ detailsOpen });
    },
    setOutline: (outlineOpen) => set({ outlineOpen }),
    setPanel: (panel) => set({ panel }),
    setHideFailed: (hideFailed) => set({ hideFailed }),
    setZoom: (zoom) => set((s) => (s.zoom === zoom ? s : { zoom })),
    setView: (view) => {
      localStorage.setItem(VIEW_KEY, view);
      set((s) => ({ view, hovered: null, threeD: s.threeD || view === "stack" }));
    },
    setMemory: (memory) => set({ memory }),
    setSpin: (spin) => set({ spin }),
    setDots: (dots) => {
      localStorage.setItem(DOTS_KEY, dots ? "1" : "0");
      set({ dots });
    },
    setThreeD: (on) =>
      set((s) => {
        // Flattened, the depth stack becomes the layers view it is drawn from.
        if (!on && s.view === "stack") {
          localStorage.setItem(VIEW_KEY, "layers");
          return { threeD: false, spin: false, view: "layers", hovered: null };
        }
        return on ? { threeD: true, hovered: null } : { threeD: false, spin: false, hovered: null };
      }),
  }));

const MapStoreContext = createContext<MapStore>(createMapStore());

export const MapStoreProvider = MapStoreContext;

export const useMapStore = () => use(MapStoreContext);

export function useMap<T>(selector: (s: MapState) => T): T {
  return useStore(use(MapStoreContext), selector);
}

export const VIEW_KEY = "paprish.view";

export const primarySelection = (s: Pick<MapState, "selected">) => s.selected.at(-1) ?? null;

import type { MapApi } from "@/features/map/canvas/api";
import type { useMap } from "@/features/map/store";
import type { ViewLayout } from "@/features/map/views/types";
import type { GraphIndex } from "@/lib/graph";

/** What the page exposes on window.__paprish for the e2e suite and the benchmark. */
export interface PaprishHook {
  api: { current: MapApi | null };
  store: typeof useMap;
  layout: ViewLayout | null;
  index: GraphIndex;
}

export type HookWindow = Window & { __paprish?: PaprishHook };

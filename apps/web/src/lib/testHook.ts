import type { MapApi } from "@/canvas/api";
import type { useMap } from "@/state/store";
import type { MindLayout } from "@/views/mind/layout";
import type { GraphIndex } from "./graph";

/** What the page exposes on window.__paprish for the e2e suite and the benchmark. */
export interface PaprishHook {
  api: { current: MapApi | null };
  store: typeof useMap;
  layout: MindLayout | null;
  index: GraphIndex;
}

export type HookWindow = Window & { __paprish?: PaprishHook };

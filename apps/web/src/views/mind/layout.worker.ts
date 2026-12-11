import { type GraphIndex, indexGraph } from "@/lib/graph";
import type { PaperGraph } from "@/types/papergraph";
import { layoutMind } from "./layout";

export type LayoutRequest =
  | { kind: "init"; graph: PaperGraph }
  | { kind: "layout"; id: number; collapsed: string[]; hideFailed: boolean };

let index: GraphIndex | null = null;

self.onmessage = (event: MessageEvent<LayoutRequest>) => {
  const msg = event.data;
  if (msg.kind === "init") {
    index = indexGraph(msg.graph);
    return;
  }
  if (!index) return;
  const layout = layoutMind(index, {
    collapsed: new Set(msg.collapsed),
    hideFailed: msg.hideFailed,
  });
  self.postMessage({
    id: msg.id,
    pivot: layout.pivot,
    placed: [...layout.placed.values()],
    links: layout.links,
    width: layout.width,
    height: layout.height,
  });
};

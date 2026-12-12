import { type GraphIndex, indexGraph } from "@/lib/graph";
import type { PaperGraph } from "@/types/papergraph";
import { layoutMind, type Size } from "./layout";

export type LayoutRequest =
  | { kind: "init"; graph: PaperGraph; sizes: [string, Size][] }
  | { kind: "layout"; id: number; collapsed: string[]; hideFailed: boolean };

let index: GraphIndex | null = null;
let sizes = new Map<string, Size>();

self.onmessage = (event: MessageEvent<LayoutRequest>) => {
  const msg = event.data;
  if (msg.kind === "init") {
    index = indexGraph(msg.graph);
    sizes = new Map(msg.sizes);
    return;
  }
  if (!index) return;
  const layout = layoutMind(index, {
    collapsed: new Set(msg.collapsed),
    hideFailed: msg.hideFailed,
    sizes,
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

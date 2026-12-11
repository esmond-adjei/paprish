"use client";

import { useEffect, useRef, useState } from "react";
import type { PaperGraph } from "@/types/papergraph";
import type { MindLayout, Placed } from "./layout";
import type { LayoutRequest } from "./layout.worker";

interface Reply {
  id: number;
  pivot: string;
  placed: Placed[];
  links: [string, string][];
  width: number;
  height: number;
}

/** Runs the mind-map layout in a Web Worker so large graphs never block input. */
export function useMindLayout(
  graph: PaperGraph,
  collapsed: ReadonlySet<string>,
  hideFailed: boolean,
  ready: boolean,
) {
  const [worker, setWorker] = useState<Worker | null>(null);
  const latest = useRef(0);
  const [layout, setLayout] = useState<MindLayout | null>(null);

  useEffect(() => {
    const w = new Worker(new URL("./layout.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (event: MessageEvent<Reply>) => {
      const r = event.data;
      if (r.id !== latest.current) return;
      setLayout({
        pivot: r.pivot,
        placed: new Map(r.placed.map((p) => [p.id, p])),
        links: r.links,
        width: r.width,
        height: r.height,
      });
    };
    w.postMessage({ kind: "init", graph } satisfies LayoutRequest);
    setWorker(w);
    return () => w.terminate();
  }, [graph]);

  useEffect(() => {
    if (!worker || !ready) return;
    latest.current += 1;
    worker.postMessage({
      kind: "layout",
      id: latest.current,
      collapsed: [...collapsed],
      hideFailed,
    } satisfies LayoutRequest);
  }, [worker, collapsed, hideFailed, ready]);

  return layout;
}

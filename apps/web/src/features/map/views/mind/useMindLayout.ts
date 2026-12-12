"use client";

import { useEffect, useRef, useState } from "react";
import type { PaperGraph } from "@/types/papergraph";
import type { Placed, ViewLayout } from "../types";
import type { Size } from "./layout";
import type { LayoutRequest } from "./layout.worker";

interface Reply {
  id: number;
  pivot: string;
  placed: Placed[];
  links: [string, string][];
  width: number;
  height: number;
}

/** Runs the mind-map layout in a Web Worker; `sizes` (measured text boxes) must be ready first. */
// The last layout of each graph, shown at once when its map comes back while the worker lays it out again.
const laidOut = new WeakMap<PaperGraph, ViewLayout>();

export function useMindLayout(
  graph: PaperGraph,
  sizes: ReadonlyMap<string, Size> | null,
  collapsed: ReadonlySet<string>,
  hideFailed: boolean,
  ready: boolean,
) {
  const [worker, setWorker] = useState<Worker | null>(null);
  const latest = useRef(0);
  const [layout, setLayout] = useState<ViewLayout | null>(() => laidOut.get(graph) ?? null);

  useEffect(() => {
    if (!sizes) return;
    const w = new Worker(new URL("./layout.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (event: MessageEvent<Reply>) => {
      const r = event.data;
      if (r.id !== latest.current) return;
      const next: ViewLayout = {
        view: "mind",
        pivot: r.pivot,
        placed: new Map(r.placed.map((p) => [p.id, p])),
        links: r.links,
        width: r.width,
        height: r.height,
        vertical: false,
        elbow: false,
        relations: "selection",
        notes: [],
        rules: [],
      };
      laidOut.set(graph, next);
      setLayout(next);
    };
    w.postMessage({ kind: "init", graph, sizes: [...sizes] } satisfies LayoutRequest);
    setWorker(w);
    return () => w.terminate();
  }, [graph, sizes]);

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

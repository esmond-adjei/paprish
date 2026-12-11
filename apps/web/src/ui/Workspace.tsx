"use client";

import dynamic from "next/dynamic";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { type MapApi, MapApiContext } from "@/canvas/api";
import { buildScene } from "@/canvas/scene";
import { announce } from "@/lib/describe";
import { ancestors, indexGraph } from "@/lib/graph";
import type { HookWindow } from "@/lib/testHook";
import { primarySelection, useMap } from "@/state/store";
import type { PaperGraph } from "@/types/papergraph";
import { defaultCollapsed, mindChildren, mindPivot } from "@/views/mind/layout";
import { type Direction, importanceOrder, step } from "@/views/mind/navigate";
import { useMindLayout } from "@/views/mind/useMindLayout";
import { HoverCard } from "./HoverCard";
import { Inspector } from "./Inspector";
import { Outline } from "./Outline";
import { Toolbar } from "./Toolbar";
import { useTheme } from "./useTheme";

const Stage = dynamic(() => import("@/canvas/Stage").then((m) => m.Stage), { ssr: false });

const ARROWS: Record<string, Direction> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
};

export interface WorkspaceProps {
  graph: PaperGraph;
  bench?: boolean;
}

export function Workspace({ graph, bench = false }: WorkspaceProps) {
  const index = useMemo(() => indexGraph(graph), [graph]);
  const graphKey = graph.paper.id;
  const ready = useMap((s) => s.graphKey === graphKey);
  const collapsed = useMap((s) => s.collapsed);
  const hideFailed = useMap((s) => s.hideFailed);
  const allEdges = useMap((s) => s.allEdges);
  const selected = useMap((s) => s.selected);
  const hovered = useMap((s) => s.hovered);
  const flyTick = useMap((s) => s.flyTick);
  const primary = useMap(primarySelection);
  const palette = useTheme();
  const layout = useMindLayout(graph, collapsed, hideFailed, ready);
  const api = useRef<MapApi | null>(null);
  const flown = useRef(0);
  const [message, setMessage] = useState("");

  useEffect(() => {
    useMap
      .getState()
      .load(graphKey, bench ? new Set() : defaultCollapsed(index), { allEdges: bench });
  }, [graphKey, index, bench]);

  const reachable = useMemo(() => {
    const out = new Set<string>();
    const walk = (id: string) => {
      out.add(id);
      for (const c of mindChildren(index, id, { hideFailed })) walk(c);
    };
    walk(mindPivot(index));
    return out;
  }, [index, hideFailed]);

  const scene = useMemo(
    () =>
      layout && palette
        ? buildScene({ index, layout, palette, selected, hovered, allEdges })
        : null,
    [index, layout, palette, selected, hovered, allEdges],
  );

  useEffect(() => {
    if (!primary) return;
    const hiddenBy = ancestors(index, primary).filter((a) => collapsed.has(a));
    if (hiddenBy.length) useMap.getState().expand(hiddenBy);
  }, [primary, index, collapsed]);

  useEffect(() => {
    if (!primary || !layout || flyTick === flown.current || !layout.placed.has(primary)) return;
    flown.current = flyTick;
    api.current?.flyTo(primary);
  }, [primary, layout, flyTick]);

  useEffect(() => {
    const n = primary ? index.byId.get(primary) : undefined;
    setMessage(n ? announce(n, reachable.has(n.id)) : "");
  }, [primary, index, reachable]);

  useEffect(() => {
    (window as HookWindow).__paprish = { api, store: useMap, layout, index };
  }, [layout, index]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && !(e.target instanceof HTMLInputElement))
        useMap.getState().select(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const onCanvasKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!layout || e.altKey || e.ctrlKey || e.metaKey) return;
    const store = useMap.getState();
    const current = primarySelection(store);
    const select = (id: string | null) => {
      if (!id) return;
      e.preventDefault();
      store.select(id, { fly: true });
    };
    const dir = ARROWS[e.key];
    if (dir) {
      e.preventDefault();
      if (!current || !layout.placed.has(current)) return select(layout.pivot);
      return select(step(index, layout, current, dir));
    }
    switch (e.key) {
      case "Tab": {
        const order = importanceOrder(index, layout);
        const at = current ? order.indexOf(current) : -1;
        const next = e.shiftKey ? (at === -1 ? order.length - 1 : at - 1) : at + 1;
        return select(order[next] ?? null);
      }
      case "Enter":
        if (current) {
          e.preventDefault();
          store.focusInspector();
        }
        return;
      case " ":
        if (current && mindChildren(index, current, { hideFailed }).length) {
          e.preventDefault();
          store.toggleCollapsed(current);
        }
        return;
      case "+":
      case "=":
        e.preventDefault();
        return api.current?.zoomBy(1.4);
      case "-":
        e.preventDefault();
        return api.current?.zoomBy(1 / 1.4);
      case "0":
        e.preventDefault();
        return api.current?.fit();
    }
  };

  return (
    <MapApiContext value={api}>
      <div className="flex h-dvh flex-col overflow-hidden bg-page">
        <Toolbar graph={graph} shown={layout?.placed.size ?? 0} />
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] md:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[300px_minmax(0,1fr)_380px]">
          <aside className="sr-only border-r border-line xl:not-sr-only xl:flex xl:min-h-0 xl:flex-col">
            <Outline index={index} />
          </aside>
          <section
            className="relative min-h-0 overflow-hidden outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: the canvas region takes keys for map navigation
            tabIndex={0}
            role="application"
            aria-label="Mind map. Arrow keys move between connected nodes, Tab walks by importance, Enter opens details, plus and minus zoom."
            aria-roledescription="mind map"
            onKeyDown={onCanvasKey}
            data-testid="canvas"
          >
            {layout && scene && palette ? (
              <Stage
                index={index}
                layout={layout}
                scene={scene}
                palette={palette}
                continuous={bench}
              />
            ) : (
              <p className="eyebrow absolute inset-0 grid place-items-center">Laying out</p>
            )}
          </section>
          <aside
            className="hidden min-h-0 overflow-y-auto border-l border-line bg-page md:block"
            aria-label="Details"
          >
            <Inspector index={index} layout={layout} reachable={reachable} />
          </aside>
        </div>
        <HoverCard index={index} />
        <p aria-live="polite" className="sr-only" data-testid="live">
          {message}
        </p>
      </div>
    </MapApiContext>
  );
}

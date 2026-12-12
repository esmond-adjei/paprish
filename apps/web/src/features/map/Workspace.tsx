"use client";

import { useMemo } from "react";
import { TopBar } from "@/components/TopBar";
import { useTheme } from "@/hooks/useTheme";
import { indexGraph } from "@/lib/graph";
import type { PaperGraph } from "@/types/papergraph";
import { MapPane } from "./MapPane";
import { MapTools, OutlineToggle } from "./panels/MapTools";

/** A graph on its own, without a paper behind it: the built-in sample and the benchmark. */
export function Workspace({ graph, bench = false }: { graph: PaperGraph; bench?: boolean }) {
  const index = useMemo(() => indexGraph(graph), [graph]);
  const palette = useTheme();
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-page">
      <TopBar paper={graph.paper} start={<OutlineToggle />}>
        <MapTools />
      </TopBar>
      <div className="min-h-0 flex-1">
        <MapPane index={index} graphKey={graph.paper.id} palette={palette} bench={bench} />
      </div>
    </div>
  );
}

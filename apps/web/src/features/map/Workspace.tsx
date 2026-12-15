"use client";

import { useMemo } from "react";
import { useTheme } from "@/hooks/useTheme";
import { indexGraph } from "@/lib/graph";
import type { PaperGraph } from "@/types/papergraph";
import { MapPane } from "./MapPane";

/** A graph on its own, without a paper behind it: the built-in sample and the benchmark. */
export function Workspace({ graph, bench = false }: { graph: PaperGraph; bench?: boolean }) {
  const index = useMemo(() => indexGraph(graph), [graph]);
  const palette = useTheme();
  return (
    <div className="absolute inset-0 overflow-hidden bg-page">
      <MapPane index={index} graphKey={graph.paper.id} palette={palette} bench={bench} />
    </div>
  );
}

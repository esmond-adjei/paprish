"use client";

import { useMemo } from "react";
import { sample } from "@/lib/sample";
import { syntheticGraph } from "@/lib/synthetic";
import { Workspace } from "@/ui/Workspace";

export function MapPage({
  synthetic,
  seed,
  bench,
}: {
  synthetic: number | null;
  seed: number;
  bench: boolean;
}) {
  // The benchmark leaves out prior work, which the mind map never draws, so every node is on screen.
  const graph = useMemo(
    () => (synthetic ? syntheticGraph(synthetic, seed, { priorWork: !bench }) : sample),
    [synthetic, seed, bench],
  );
  return <Workspace graph={graph} bench={bench} />;
}

"use client";

import { Search } from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { useMap, useMapStore } from "../store";

/** Opens map search from the map window's toolbar. */
export function MapSearch() {
  const map = useMapStore();
  const panel = useMap((s) => s.panel);
  return (
    <IconButton
      icon={Search}
      label="Search the map"
      aria-keyshortcuts="Control+K Meta+K"
      data-testid="open-search"
      pressed={panel === "search"}
      onClick={() => map.getState().setPanel(panel === "search" ? null : "search")}
    />
  );
}

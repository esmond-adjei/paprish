"use client";

import { Search } from "lucide-react";
import { Kbd } from "@/components/ui/Kbd";
import { SEARCH_KEY } from "@/lib/searchKey";
import { useMap, useMapStore } from "../store";

/** Search, for the tab bar while a map is on screen. */
export function MapTools() {
  const map = useMapStore();
  const panel = useMap((s) => s.panel);
  return (
    <button
      type="button"
      onClick={() => map.getState().setPanel(panel === "search" ? null : "search")}
      className="flex h-control w-56 items-center gap-2 rounded-sm border border-edge bg-surface px-2.5 text-left text-ui text-muted hover:bg-hover"
      aria-keyshortcuts="Control+K Meta+K"
      data-testid="open-search"
    >
      <Search className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
      <span className="flex-1 truncate">Search the map</span>
      <span aria-hidden>
        <Kbd>{SEARCH_KEY}</Kbd>
      </span>
    </button>
  );
}

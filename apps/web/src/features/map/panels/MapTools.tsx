"use client";

import { CircleHelp, PanelLeft, Search } from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { Kbd } from "@/components/ui/Kbd";
import { useMap } from "../store";

export function OutlineToggle() {
  const outlineOpen = useMap((s) => s.outlineOpen);
  return (
    <IconButton
      icon={PanelLeft}
      label={outlineOpen ? "Hide outline" : "Show outline"}
      pressed={outlineOpen}
      onClick={() => useMap.getState().setOutline(!outlineOpen)}
    />
  );
}

/** Search and the key, for the tab bar while a map is on screen. */
export function MapTools() {
  const panel = useMap((s) => s.panel);
  return (
    <>
      <button
        type="button"
        onClick={() => useMap.getState().setPanel(panel === "search" ? null : "search")}
        className="flex h-control w-56 items-center gap-2 border border-edge bg-surface px-2.5 text-left text-ui text-muted hover:bg-hover"
        aria-keyshortcuts="Control+K Meta+K"
        data-testid="open-search"
      >
        <Search className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
        <span className="flex-1 truncate">Search the map</span>
        <span aria-hidden>
          <Kbd>Ctrl K</Kbd>
        </span>
      </button>
      <IconButton
        icon={CircleHelp}
        label="Key"
        pressed={panel === "key"}
        aria-expanded={panel === "key"}
        aria-controls="map-key"
        onClick={() => useMap.getState().setPanel(panel === "key" ? null : "key")}
      />
    </>
  );
}

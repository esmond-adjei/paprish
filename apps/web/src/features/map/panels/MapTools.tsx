"use client";

import { CircleHelp, PanelLeft, Search } from "lucide-react";
import { iconButton } from "@/components/iconButton";
import { useMap } from "../store";

export function OutlineToggle() {
  const outlineOpen = useMap((s) => s.outlineOpen);
  return (
    <button
      type="button"
      className={iconButton}
      aria-pressed={outlineOpen}
      aria-label={outlineOpen ? "Hide outline" : "Show outline"}
      title="Outline"
      onClick={() => useMap.getState().setOutline(!outlineOpen)}
    >
      <PanelLeft className="size-[18px]" strokeWidth={1.75} />
    </button>
  );
}

/** Search and the key, for the top bar while a map is on screen. */
export function MapTools() {
  const panel = useMap((s) => s.panel);
  return (
    <>
      <button
        type="button"
        onClick={() => useMap.getState().setPanel(panel === "search" ? null : "search")}
        className="flex h-9 w-56 items-center gap-2 border border-line bg-surface px-3 text-left text-[14px] text-muted hover:border-line-strong"
        aria-label="Search the paper"
        aria-keyshortcuts="Control+K Meta+K"
        data-testid="open-search"
      >
        <Search className="size-4" strokeWidth={1.75} />
        <span className="flex-1">Search the map</span>
        <kbd className="font-mono text-[12px] text-icon">Ctrl K</kbd>
      </button>
      <button
        type="button"
        className={`${iconButton} w-auto gap-1.5 px-2.5 text-[14px]`}
        aria-pressed={panel === "key"}
        aria-expanded={panel === "key"}
        aria-controls="map-key"
        onClick={() => useMap.getState().setPanel(panel === "key" ? null : "key")}
      >
        <CircleHelp className="size-[18px]" strokeWidth={1.75} />
        Key
      </button>
    </>
  );
}

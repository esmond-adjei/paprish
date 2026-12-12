"use client";

import { Minus, Plus, Scan } from "lucide-react";
import { useMapApi } from "@/features/map/canvas/api";

const btn = "flex size-10 items-center justify-center text-body hover:bg-hover hover:text-ink";

export function ZoomControls() {
  const api = useMapApi();
  return (
    <div
      role="toolbar"
      aria-label="Zoom"
      className="pointer-events-auto flex flex-col border border-line bg-surface"
    >
      <button
        type="button"
        className={btn}
        aria-label="Zoom in"
        title="Zoom in (+)"
        onClick={() => api.current?.zoomBy(1.4)}
      >
        <Plus className="size-[18px]" strokeWidth={1.75} />
      </button>
      <button
        type="button"
        className={`${btn} border-y border-line`}
        aria-label="Zoom out"
        title="Zoom out (-)"
        onClick={() => api.current?.zoomBy(1 / 1.4)}
      >
        <Minus className="size-[18px]" strokeWidth={1.75} />
      </button>
      <button
        type="button"
        className={btn}
        aria-label="Show the whole map"
        title="Show the whole map (0)"
        onClick={() => api.current?.fit()}
      >
        <Scan className="size-[18px]" strokeWidth={1.75} />
      </button>
    </div>
  );
}

"use client";

import { Minus, Plus, Scan } from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { Toolbar } from "@/components/ui/Toolbar";
import { useMapApi } from "@/features/map/canvas/api";

export function ZoomControls() {
  const api = useMapApi();
  return (
    <Toolbar
      label="Zoom"
      orientation="vertical"
      className="pointer-events-auto rounded-md border border-line bg-surface shadow-overlay"
    >
      <IconButton
        icon={Plus}
        size="lg"
        label="Zoom in"
        shortcut="+"
        onClick={() => api.current?.zoomBy(1.4)}
      />
      <IconButton
        icon={Minus}
        size="lg"
        label="Zoom out"
        shortcut="-"
        onClick={() => api.current?.zoomBy(1 / 1.4)}
      />
      <IconButton
        icon={Scan}
        size="lg"
        label="Show the whole map"
        shortcut="0"
        onClick={() => api.current?.fit()}
      />
    </Toolbar>
  );
}

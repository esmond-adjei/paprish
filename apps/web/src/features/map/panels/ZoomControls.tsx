"use client";

import { ChevronsDownUp, ChevronsUpDown, Minus, Plus, Rotate3d, Scan } from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { Toolbar } from "@/components/ui/Toolbar";
import { useMapApi } from "@/features/map/canvas/api";
import { primarySelection, useMap, useMapStore } from "@/features/map/store";
import { defaultCollapsed, mindAllOpen } from "@/features/map/views/mind/layout";
import { ancestors, branchOf, type GraphIndex } from "@/lib/graph";

export function ZoomControls({ index }: { index: GraphIndex }) {
  const api = useMapApi();
  return (
    <Toolbar
      label="Zoom"
      orientation="vertical"
      className="pointer-events-auto rounded-md border border-line bg-surface shadow-overlay"
    >
      <IconButton
        icon={Plus}
        size="sm"
        label="Zoom in"
        shortcut="+"
        onClick={() => api.current?.zoomBy(1.4)}
      />
      <IconButton
        icon={Minus}
        size="sm"
        label="Zoom out"
        shortcut="-"
        onClick={() => api.current?.zoomBy(1 / 1.4)}
      />
      <IconButton
        icon={Scan}
        size="sm"
        label="Show the whole map"
        shortcut="0"
        onClick={() => api.current?.fit()}
      />
      <FoldAll index={index} />
      <Spin />
    </Toolbar>
  );
}

function FoldAll({ index }: { index: GraphIndex }) {
  const map = useMapStore();
  const view = useMap((s) => s.view);
  const collapsed = useMap((s) => s.collapsed);
  const hideFailed = useMap((s) => s.hideFailed);
  const open = mindAllOpen(index, { collapsed, hideFailed });
  if (view !== "mind" || open === null) return null;

  const fold = () => {
    const store = map.getState();
    if (!open) return store.refold(new Set());
    const closed = defaultCollapsed(index);
    const selected = primarySelection(store);
    // The map opens whatever hides the selection, so the selection moves up to its branch.
    if (selected && ancestors(index, selected).some((a) => closed.has(a)))
      store.select(branchOf(index, selected));
    store.refold(closed);
  };
  return (
    <IconButton
      icon={open ? ChevronsDownUp : ChevronsUpDown}
      size="sm"
      label={open ? "Collapse all" : "Expand all"}
      onClick={fold}
    />
  );
}

function Spin() {
  const map = useMapStore();
  const threeD = useMap((s) => s.threeD);
  const spin = useMap((s) => s.spin);
  if (!threeD) return null;
  return (
    <IconButton
      icon={Rotate3d}
      size="sm"
      label={spin ? "Stop turning" : "Turn the map"}
      pressed={spin}
      onClick={() => map.getState().setSpin(!spin)}
    />
  );
}

"use client";

import {
  ChevronsDownUp,
  ChevronsUpDown,
  List,
  ListTree,
  type LucideIcon,
  Minus,
  Plus,
  Rotate3d,
} from "lucide-react";
import type { ReactNode } from "react";
import { Toolbar } from "@/components/ui/Toolbar";
import { useTooltip } from "@/components/ui/Tooltip";
import { useMapApi } from "@/features/map/canvas/api";
import { primarySelection, useMap, useMapStore } from "@/features/map/store";
import { closedAtDepth } from "@/features/map/views/layers";
import { defaultCollapsed, mindAllOpen } from "@/features/map/views/mind/layout";
import { ancestors, branchOf, type GraphIndex } from "@/lib/graph";

/** The map's floating dock: 2D or 3D, zoom, and the open view's folding. */
export function ZoomControls({ index }: { index: GraphIndex }) {
  const view = useMap((s) => s.view);
  const collapsed = useMap((s) => s.collapsed);
  const hideFailed = useMap((s) => s.hideFailed);
  const folds =
    view === "layers" ||
    (view === "mind" && mindAllOpen(index, { collapsed, hideFailed }) !== null);
  return (
    <Toolbar
      label="Map controls"
      orientation="vertical"
      className="pointer-events-auto w-10 items-center rounded-lg border border-line bg-surface/85 p-1 shadow-overlay backdrop-blur-sm"
    >
      <Depth />
      <Rule />
      <Zoom />
      {folds && <Rule />}
      <FoldAll index={index} />
      <LayerDepth index={index} />
    </Toolbar>
  );
}

const times = (zoom: number) => `${zoom < 10 ? zoom.toFixed(1) : Math.round(zoom)}×`;

const Rule = () => <span aria-hidden className="my-1 h-px w-5 shrink-0 bg-line" />;

function DockButton({
  label,
  tip,
  shortcut,
  pressed,
  onClick,
  className = "",
  children,
}: {
  label: string;
  /** The tooltip, when it says more than the label. */
  tip?: string;
  shortcut?: string;
  pressed?: boolean;
  onClick: () => void;
  className?: string;
  children: ReactNode;
}) {
  const { anchor, node } = useTooltip(tip ?? label, shortcut, "left");
  return (
    <>
      <button
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        aria-keyshortcuts={shortcut}
        {...anchor}
        onClick={onClick}
        className={`${anchor.className} relative grid h-7 w-8 shrink-0 place-items-center rounded-md text-body transition-colors hover:bg-hover hover:text-ink active:bg-pressed ${className}`}
      >
        {children}
      </button>
      {node}
    </>
  );
}

const Glyph = ({ icon: Icon, className = "" }: { icon: LucideIcon; className?: string }) => (
  <Icon className={`size-3.5 ${className}`} strokeWidth={1.75} aria-hidden />
);

/** One button into and out of 3D; in 3D the map can also turn. */
function Depth() {
  const map = useMapStore();
  const view = useMap((s) => s.view);
  const threeD = useMap((s) => s.threeD);
  const spin = useMap((s) => s.spin);
  const tip =
    view === "stack"
      ? "3D. Scroll to dive, drag to turn, right-drag to move, Ctrl and scroll to zoom, R resets."
      : "3D. Drag to turn, right-drag to move, scroll to zoom, R resets.";
  return (
    <>
      <DockButton
        label="3D"
        tip={tip}
        shortcut="D"
        pressed={threeD}
        onClick={() => map.getState().setThreeD(!threeD)}
        className={threeD ? "bg-active text-ink" : ""}
      >
        <span className="text-caption font-semibold">3D</span>
      </DockButton>
      {threeD && (
        <DockButton
          label={spin ? "Stop turning" : "Turn the map"}
          pressed={spin}
          onClick={() => map.getState().setSpin(!spin)}
          className={`mt-0.5 ${spin ? "bg-accent-pale text-accent" : ""}`}
        >
          <Glyph
            icon={Rotate3d}
            className={spin ? "motion-safe:animate-[spin_4s_linear_infinite]" : ""}
          />
        </DockButton>
      )}
    </>
  );
}

/** Zoom in and out around a live readout that also frames the whole map. */
function Zoom() {
  const api = useMapApi();
  const zoom = useMap((s) => s.zoom);
  return (
    <>
      <DockButton label="Zoom in" shortcut="+" onClick={() => api.current?.zoomBy(1.4)}>
        <Glyph icon={Plus} />
      </DockButton>
      <DockButton
        label={`${times(zoom)} zoom. Show the whole map`}
        shortcut="0"
        onClick={() => api.current?.fit()}
      >
        <span className="text-caption text-muted tabular-nums">{times(zoom)}</span>
      </DockButton>
      <DockButton label="Zoom out" shortcut="-" onClick={() => api.current?.zoomBy(1 / 1.4)}>
        <Glyph icon={Minus} />
      </DockButton>
    </>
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
    <DockButton label={open ? "Collapse all" : "Expand all"} onClick={fold}>
      <Glyph icon={open ? ChevronsDownUp : ChevronsUpDown} />
    </DockButton>
  );
}

function LayerDepth({ index }: { index: GraphIndex }) {
  const map = useMapStore();
  const view = useMap((s) => s.view);
  const open = useMap((s) => s.collapsed.size === 0);
  if (view !== "layers") return null;
  return (
    <DockButton
      label={open ? "Main points only" : "Show details"}
      onClick={() => map.getState().resetCollapsed(open ? closedAtDepth(index, 1) : new Set())}
    >
      <Glyph icon={open ? List : ListTree} />
    </DockButton>
  );
}

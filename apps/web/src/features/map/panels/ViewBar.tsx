"use client";

import {
  Box,
  CircleHelp,
  Layers as LayersIcon,
  List,
  ListTree,
  type LucideIcon,
  Network,
  PanelBottom,
  PanelLeftOpen,
  PanelRight,
  Quote,
  Scale,
  SquareStack,
  TextQuote,
} from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { ToggleButton } from "@/components/ui/ToggleButton";
import { useMap, useMapStore } from "@/features/map/store";
import { closedAtDepth } from "@/features/map/views/layers";
import { VIEWS, type ViewId, type ViewLayout } from "@/features/map/views/types";
import type { GraphIndex } from "@/lib/graph";

const group = "flex max-w-full flex-wrap border border-line bg-surface shadow-overlay";

const VIEW_ICON: Record<ViewId, LucideIcon> = {
  mind: Network,
  layers: LayersIcon,
  argument: Scale,
  citations: Quote,
  stack: SquareStack,
};

const DEPTHS = [
  { label: "Main points", icon: List, depth: 1, quotes: false },
  { label: "Details", icon: ListTree, depth: Number.POSITIVE_INFINITY, quotes: false },
  { label: "Sources", icon: TextQuote, depth: Number.POSITIVE_INFINITY, quotes: true },
];

/** Switches between the ways of drawing the paper and into 3D; the layers view adds how deep to open. */
export function ViewBar({
  index,
  layout,
  outlineToggle = false,
  detailsToggle = null,
}: {
  index: GraphIndex;
  layout: ViewLayout | null;
  /** Offers to open the outline, which then closes from its own header. */
  outlineToggle?: boolean;
  /** Where the details drawer opens, or null when details live in their own panel. */
  detailsToggle?: "side" | "below" | null;
}) {
  const map = useMapStore();
  const view = useMap((s) => s.view);
  const quotes = useMap((s) => s.quotes);
  const threeD = useMap((s) => s.threeD);
  const collapsed = useMap((s) => s.collapsed);
  const primary = useMap((s) => s.selected.at(-1) ?? null);
  const detailsOpen = useMap((s) => s.detailsOpen);
  const panel = useMap((s) => s.panel);
  const missing = primary && layout?.view === view && !layout.placed.has(primary);
  const allOpen = collapsed.size === 0;
  const depth =
    quotes && allOpen ? 2 : allOpen ? 1 : sameSet(collapsed, closedAtDepth(index, 1)) ? 0 : -1;

  return (
    <div className="pointer-events-auto flex flex-wrap items-center gap-2">
      {outlineToggle && (
        <div className={group}>
          <IconButton
            icon={PanelLeftOpen}
            label="Show outline"
            shortcut="O"
            onClick={() => map.getState().setOutline(true)}
          />
        </div>
      )}
      <fieldset className={group} data-testid="views">
        <legend className="sr-only">View</legend>
        {VIEWS.map((v) => (
          <ToggleButton
            key={v.id}
            pressed={view === v.id}
            icon={VIEW_ICON[v.id]}
            shortcut={v.key}
            onClick={() => map.getState().setView(v.id)}
          >
            {v.label}
          </ToggleButton>
        ))}
      </fieldset>
      <div className={group}>
        <ToggleButton
          pressed={threeD}
          icon={Box}
          shortcut="D"
          tip={
            view === "stack"
              ? "3D. Scroll to dive, drag to turn, right-drag to move, Ctrl and scroll to zoom, R resets."
              : "3D. Drag to turn, right-drag to move, scroll to zoom, R resets."
          }
          onClick={() => map.getState().setThreeD(!threeD)}
        >
          3D
        </ToggleButton>
      </div>
      {view === "layers" && (
        <fieldset className={group}>
          <legend className="sr-only">How deep</legend>
          {DEPTHS.map((d, i) => (
            <ToggleButton
              key={d.label}
              pressed={depth === i}
              icon={d.icon}
              narrow="md"
              onClick={() => {
                const store = map.getState();
                store.resetCollapsed(
                  Number.isFinite(d.depth) ? closedAtDepth(index, d.depth) : new Set(),
                );
                store.setQuotes(d.quotes);
              }}
            >
              {d.label}
            </ToggleButton>
          ))}
        </fieldset>
      )}
      <div className={`${group} ml-auto`}>
        <IconButton
          icon={CircleHelp}
          label="Key"
          pressed={panel === "key"}
          aria-expanded={panel === "key"}
          aria-controls="map-key"
          onClick={() => map.getState().setPanel(panel === "key" ? null : "key")}
        />
        {detailsToggle && (
          <IconButton
            icon={detailsToggle === "below" ? PanelBottom : PanelRight}
            label={detailsOpen ? "Hide details" : "Show details"}
            shortcut="I"
            pressed={detailsOpen}
            onClick={() => map.getState().setDetails(!detailsOpen)}
          />
        )}
      </div>
      {missing && (
        <p
          className="border border-line bg-surface px-3 py-1.5 text-caption text-muted shadow-overlay"
          role="status"
        >
          The selected topic is not part of this view.
        </p>
      )}
    </div>
  );
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>) {
  return a.size === b.size && [...a].every((x) => b.has(x));
}

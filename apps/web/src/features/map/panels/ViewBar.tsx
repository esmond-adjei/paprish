"use client";

import {
  Box,
  Brain,
  CircleHelp,
  Grip,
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
} from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { ToggleButton } from "@/components/ui/ToggleButton";
import { useMap, useMapStore } from "@/features/map/store";
import { closedAtDepth } from "@/features/map/views/layers";
import { VIEWS, type ViewId, type ViewLayout } from "@/features/map/views/types";
import type { GraphIndex } from "@/lib/graph";
import type { Palette } from "@/lib/palette";
import type { Scene } from "../canvas/scene";
import { ExportMenu } from "./ExportMenu";
import { MapSearch } from "./MapTools";
import { WordingMenu } from "./WordingMenu";

const FLOATING =
  "flex max-w-full flex-wrap rounded-md border border-line bg-surface shadow-overlay";
const INLINE = "flex shrink-0 items-center";

const VIEW_ICON: Record<ViewId, LucideIcon> = {
  mind: Network,
  layers: LayersIcon,
  argument: Scale,
  citations: Quote,
  stack: SquareStack,
};

const DEPTHS = [
  { label: "Main points", icon: List, depth: 1 },
  { label: "Details", icon: ListTree, depth: Number.POSITIVE_INFINITY },
];

/** Switches between the ways of drawing the paper and into 3D; the layers view adds how deep to open. */
export function ViewBar({
  index,
  layout,
  outlineToggle = false,
  detailsToggle = null,
  inline = false,
  scene = null,
  palette = null,
}: {
  index: GraphIndex;
  layout: ViewLayout | null;
  scene?: Scene | null;
  palette?: Palette | null;
  /** Offers to open the outline, which then closes from its own header. */
  outlineToggle?: boolean;
  /** Where the details drawer opens, or null when details live in their own panel. */
  detailsToggle?: "side" | "below" | null;
  /** Sits in the map window's title row rather than floating over the map. */
  inline?: boolean;
}) {
  const map = useMapStore();
  const view = useMap((s) => s.view);
  const threeD = useMap((s) => s.threeD);
  const collapsed = useMap((s) => s.collapsed);
  const detailsOpen = useMap((s) => s.detailsOpen);
  const outlineOpen = useMap((s) => s.outlineOpen);
  const panel = useMap((s) => s.panel);
  const dots = useMap((s) => s.dots);
  const memory = useMap((s) => s.memory);
  const group = inline ? INLINE : FLOATING;
  const allOpen = collapsed.size === 0;
  const depth = allOpen ? 1 : sameSet(collapsed, closedAtDepth(index, 1)) ? 0 : -1;
  // Inline, the options for the open view stand apart from the view tabs; floating groups have their own frames.
  const divider = inline && <span aria-hidden className="h-4 w-px shrink-0 bg-line" />;

  return (
    <div
      className={
        inline
          ? "no-scrollbar fade-edges-x flex min-w-0 flex-1 items-center gap-2 overflow-x-auto overscroll-x-contain pr-1"
          : "pointer-events-auto flex flex-wrap items-center gap-2"
      }
      // A squeezed title row scrolls sideways: swipe, or turn the wheel over it.
      onWheel={
        inline
          ? (e) => {
              if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY;
            }
          : undefined
      }
    >
      {outlineToggle && (
        <div className={group}>
          <IconButton
            icon={PanelLeftOpen}
            label={outlineOpen ? "Hide outline" : "Show outline"}
            shortcut="O"
            pressed={outlineOpen}
            onClick={() => map.getState().setOutline(!outlineOpen)}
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
      {divider}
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
      {view === "layers" && divider}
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
              }}
            >
              {d.label}
            </ToggleButton>
          ))}
        </fieldset>
      )}
      <div className={`${group} ml-auto gap-0.5`}>
        <MapSearch />
        {index.paperId && index.version != null && (
          <WordingMenu paperId={index.paperId} version={index.version} />
        )}
        <ExportMenu
          index={index}
          scene={scene}
          palette={palette}
          view={VIEWS.find((v) => v.id === view)?.label ?? "Map"}
        />
        {index.paperId && (
          <IconButton
            icon={Brain}
            label={memory ? "Hide what you remember" : "Show what you remember"}
            pressed={memory}
            onClick={() => map.getState().setMemory(!memory)}
          />
        )}
        <IconButton
          icon={Grip}
          label={dots ? "Hide the dot grid" : "Show a dot grid"}
          pressed={dots}
          onClick={() => map.getState().setDots(!dots)}
        />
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
      {!inline && <OffView layout={layout} />}
    </div>
  );
}

/** Says when the selected topic is not drawn in the current view. */
export function OffView({ layout }: { layout: ViewLayout | null }) {
  const view = useMap((s) => s.view);
  const primary = useMap((s) => s.selected.at(-1) ?? null);
  if (!primary || layout?.view !== view || layout.placed.has(primary)) return null;
  return (
    <p
      className="pointer-events-auto rounded-md border border-line bg-surface px-3 py-1.5 text-caption text-muted shadow-overlay"
      role="status"
    >
      You won't find the selected topic in this view.
    </p>
  );
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>) {
  return a.size === b.size && [...a].every((x) => b.has(x));
}

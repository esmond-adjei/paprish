"use client";

import {
  Layers as LayersIcon,
  type LucideIcon,
  Network,
  PanelLeftOpen,
  Quote,
  Scale,
  SquareStack,
} from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { ToggleButton } from "@/components/ui/ToggleButton";
import { useMap, useMapStore } from "@/features/map/store";
import { VIEWS, type ViewId, type ViewLayout } from "@/features/map/views/types";
import type { GraphIndex } from "@/lib/graph";
import type { Palette } from "@/lib/palette";
import type { Scene } from "../canvas/scene";
import { DisplayMenu } from "./DisplayMenu";
import { ExportMenu } from "./ExportMenu";
import { MapSearch } from "./MapTools";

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

/** Switches between the ways of drawing the paper. */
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
  const outlineOpen = useMap((s) => s.outlineOpen);
  const group = inline ? INLINE : FLOATING;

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
      <div className={`${group} ml-auto gap-0.5`}>
        <MapSearch />
        <DisplayMenu paperId={index.paperId} version={index.version} details={detailsToggle} />
        <ExportMenu
          index={index}
          scene={scene}
          palette={palette}
          view={VIEWS.find((v) => v.id === view)?.label ?? "Map"}
        />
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
      The selected topic isn't shown in this view.
    </p>
  );
}

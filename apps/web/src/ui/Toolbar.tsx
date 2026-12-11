"use client";

import { useMapApi } from "@/canvas/api";
import { tierOf } from "@/canvas/tiers";
import { type ThemeChoice, useMap } from "@/state/store";
import type { PaperGraph } from "@/types/papergraph";

const VIEWS = [
  { id: "mind", label: "Mind map", ready: true },
  { id: "layers", label: "Depth layers", ready: false },
  { id: "argument", label: "Argument graph", ready: false },
  { id: "citations", label: "Citation context", ready: false },
] as const;

const NEXT_THEME: Record<ThemeChoice, ThemeChoice> = {
  system: "light",
  light: "dark",
  dark: "system",
};
const THEME_LABEL: Record<ThemeChoice, string> = { system: "System", light: "Light", dark: "Dark" };
const TIER_LABEL = { far: "Overview", mid: "Labels", near: "Summaries", close: "Quotes" } as const;

const button =
  "inline-flex h-8 min-w-8 items-center justify-center border border-line px-2 font-mono text-[13px] text-body hover:bg-hover hover:text-ink";

export function Toolbar({ graph, shown }: { graph: PaperGraph; shown: number }) {
  const api = useMapApi();
  const theme = useMap((s) => s.theme);
  const hideFailed = useMap((s) => s.hideFailed);
  const zoom = useMap((s) => s.zoom);

  return (
    <header className="flex h-12 shrink-0 items-center gap-6 border-b border-line bg-page px-4">
      <span className="font-mono text-[15px] text-ink">paprish</span>
      <nav aria-label="Views" className="flex h-full items-stretch">
        {VIEWS.map((v) =>
          v.ready ? (
            <span
              key={v.id}
              aria-current="page"
              className="flex items-center border-b-2 border-accent px-3 font-mono text-[13px] text-ink"
            >
              {v.label}
            </span>
          ) : (
            <span
              key={v.id}
              aria-disabled="true"
              title="Arrives in M2"
              className="flex items-center border-b-2 border-transparent px-3 font-mono text-[13px] text-icon"
            >
              {v.label}
            </span>
          ),
        )}
      </nav>
      <p className="min-w-0 flex-1 truncate text-[13px] text-muted" title={graph.paper.title}>
        {graph.paper.title}
      </p>
      <span className="font-mono text-[13px] text-muted" data-testid="node-count">
        {shown} of {graph.nodes.length} nodes
      </span>
      <label className="flex cursor-pointer items-center gap-2 text-[13px] text-body">
        <input
          type="checkbox"
          className="size-4 accent-[var(--accent)]"
          checked={!hideFailed}
          onChange={(e) => useMap.getState().setHideFailed(!e.target.checked)}
        />
        Show failed
      </label>
      <fieldset className="flex items-center">
        <legend className="sr-only">Zoom</legend>
        <button
          type="button"
          className={button}
          aria-label="Zoom out"
          onClick={() => api.current?.zoomBy(1 / 1.4)}
        >
          -
        </button>
        <button
          type="button"
          className={`${button} -ml-px w-36 gap-2`}
          aria-label="Fit the map to the screen"
          onClick={() => api.current?.fit()}
          data-testid="zoom-readout"
        >
          <span>{Math.round(zoom * 100)}%</span>
          <span className="text-icon">{TIER_LABEL[tierOf(zoom)]}</span>
        </button>
        <button
          type="button"
          className={`${button} -ml-px`}
          aria-label="Zoom in"
          onClick={() => api.current?.zoomBy(1.4)}
        >
          +
        </button>
      </fieldset>
      <button
        type="button"
        className={`${button} w-24`}
        onClick={() => useMap.getState().setTheme(NEXT_THEME[theme])}
        aria-label={`Theme: ${THEME_LABEL[theme]}. Switch to ${THEME_LABEL[NEXT_THEME[theme]]}`}
      >
        {THEME_LABEL[theme]}
      </button>
    </header>
  );
}

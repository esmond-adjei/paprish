"use client";

import { useMap } from "@/features/map/store";
import { closedAtDepth } from "@/features/map/views/layers";
import { VIEWS, type ViewLayout } from "@/features/map/views/types";
import type { GraphIndex } from "@/lib/graph";

const seg =
  "h-8 px-3 text-[13px] text-muted hover:bg-hover hover:text-ink aria-pressed:bg-hover aria-pressed:text-ink";

const DEPTHS = [
  { label: "Main points", depth: 1, quotes: false },
  { label: "Details", depth: Number.POSITIVE_INFINITY, quotes: false },
  { label: "Sources", depth: Number.POSITIVE_INFINITY, quotes: true },
];

/** Switches between the ways of drawing the paper and into 3D; the layers view adds how deep to open. */
export function ViewBar({ index, layout }: { index: GraphIndex; layout: ViewLayout | null }) {
  const view = useMap((s) => s.view);
  const quotes = useMap((s) => s.quotes);
  const threeD = useMap((s) => s.threeD);
  const collapsed = useMap((s) => s.collapsed);
  const primary = useMap((s) => s.selected.at(-1) ?? null);
  const missing = primary && layout?.view === view && !layout.placed.has(primary);
  const allOpen = collapsed.size === 0;
  const depth =
    quotes && allOpen ? 2 : allOpen ? 1 : sameSet(collapsed, closedAtDepth(index, 1)) ? 0 : -1;

  return (
    <div className="pointer-events-auto flex flex-wrap items-center gap-2">
      <fieldset className="flex border border-line bg-surface" data-testid="views">
        <legend className="sr-only">View</legend>
        {VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            aria-pressed={view === v.id}
            title={`${v.label} (${v.key})`}
            className={seg}
            onClick={() => useMap.getState().setView(v.id)}
          >
            {v.label}
          </button>
        ))}
      </fieldset>
      <button
        type="button"
        aria-pressed={threeD}
        title="3D (D)"
        className={`${seg} border border-line bg-surface`}
        onClick={() => useMap.getState().setThreeD(!threeD)}
      >
        3D
      </button>
      {threeD && (
        <p className="border border-line bg-surface px-3 py-1.5 text-[13px] text-muted">
          {view === "stack"
            ? "Scroll to dive. Drag to turn, right-drag to move, Ctrl and scroll to zoom. R resets."
            : "Drag to turn, right-drag to move, scroll to zoom. R resets."}
        </p>
      )}
      {view === "layers" && (
        <fieldset className="flex border border-line bg-surface">
          <legend className="sr-only">How deep</legend>
          {DEPTHS.map((d, i) => (
            <button
              key={d.label}
              type="button"
              aria-pressed={depth === i}
              className={seg}
              onClick={() => {
                const store = useMap.getState();
                store.resetCollapsed(
                  Number.isFinite(d.depth) ? closedAtDepth(index, d.depth) : new Set(),
                );
                store.setQuotes(d.quotes);
              }}
            >
              {d.label}
            </button>
          ))}
        </fieldset>
      )}
      {missing && (
        <p
          className="border border-line bg-surface px-3 py-1.5 text-[13px] text-muted"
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

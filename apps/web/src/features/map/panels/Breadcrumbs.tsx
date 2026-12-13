"use client";

import { ChevronRight } from "lucide-react";
import { primarySelection, useMap, useMapStore } from "@/features/map/store";
import { ancestors, type GraphIndex } from "@/lib/graph";
import { plainMath } from "@/lib/math";
import { nodeColour } from "./colour";

/** Where the selection sits: the gist, its branch, and every step down to it. */
export function Breadcrumbs({ index }: { index: GraphIndex }) {
  const map = useMapStore();
  const id = useMap(primarySelection);
  if (!id || !index.byId.has(id)) return null;
  const trail = [...ancestors(index, id).reverse(), id];
  return (
    <nav
      aria-label="Where you are"
      className="pointer-events-auto max-w-full"
      data-testid="breadcrumbs"
    >
      <ol className="flex items-center gap-1 overflow-hidden rounded-md border border-line bg-surface px-2 py-1.5 text-caption shadow-overlay">
        {trail.map((t, i) => {
          const n = index.byId.get(t);
          if (!n) return null;
          const last = i === trail.length - 1;
          return (
            <li key={t} className="flex min-w-0 items-center gap-1">
              {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-icon" aria-hidden />}
              <button
                type="button"
                aria-current={last ? "location" : undefined}
                className={`flex min-w-0 items-center gap-1.5 px-1.5 py-0.5 hover:bg-hover ${last ? "text-ink" : "text-muted"}`}
                onClick={() => map.getState().select(t, { fly: true })}
                title={plainMath(n.label)}
              >
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ background: nodeColour(index, t) }}
                />
                <span className={`truncate ${last ? "max-w-[22rem]" : "max-w-[10rem]"}`}>
                  {plainMath(n.label)}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

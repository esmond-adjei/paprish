"use client";

import { useEffect, useState } from "react";
import { MathText } from "@/components/MathText";
import { OnTop } from "@/components/OnTop";
import { useMapApi } from "@/features/map/canvas/api";
import { useMap } from "@/features/map/store";
import { statusText } from "@/lib/describe";
import { type GraphIndex, TYPE_LABEL } from "@/lib/graph";
import { nodeColour } from "./colour";

const DELAY_MS = 300;
const WIDTH = 320;

/** The summary and source of a hovered topic; the map itself shows only titles. */
export function HoverCard({ index }: { index: GraphIndex }) {
  const hovered = useMap((s) => (s.hovered && !s.selected.includes(s.hovered) ? s.hovered : null));
  const api = useMapApi();
  const [shown, setShown] = useState<string | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    setShown(null);
    if (!hovered) return;
    const t = window.setTimeout(() => setShown(hovered), DELAY_MS);
    return () => window.clearTimeout(t);
  }, [hovered]);

  useEffect(() => {
    if (!shown) return;
    let raf = 0;
    const place = () => {
      const r = api.current?.project(shown);
      const bounds = document.querySelector("[data-testid=free-area]")?.getBoundingClientRect();
      if (!r || !bounds) {
        setPos(null);
      } else {
        const fitsRight = r.x + r.w + 14 + WIDTH <= bounds.right - 8;
        const left = Math.max(bounds.left + 8, fitsRight ? r.x + r.w + 14 : r.x - WIDTH - 14);
        const top = Math.min(Math.max(bounds.top + 8, r.y), bounds.bottom - 220);
        setPos((p) => (p && p.left === left && p.top === top ? p : { left, top }));
      }
      raf = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(raf);
  }, [shown, api]);

  const n = shown ? index.byId.get(shown) : undefined;
  if (!n || !pos) return null;
  const status = statusText(n);
  const span = n.spans?.[0];
  return (
    <OnTop>
      <div
        role="tooltip"
        data-testid="hover-card"
        className="pointer-events-none fixed z-20 rounded-md border border-line-strong bg-surface px-4 py-3 shadow-overlay"
        style={{ left: pos.left, top: pos.top, width: WIDTH }}
      >
        <p className="flex items-center gap-2 text-caption text-muted">
          <span className="size-2 rounded-full" style={{ background: nodeColour(index, n.id) }} />
          {TYPE_LABEL[n.type]}
          {status ? ` · ${status}` : ""}
        </p>
        <p className="mt-1 text-reading leading-snug font-medium text-ink">
          <MathText text={n.label} />
        </p>
        {n.summary && (
          <p className="mt-1.5 line-clamp-4 text-ui text-body">
            <MathText text={n.summary} />
          </p>
        )}
        {span && <p className="quote mt-2 line-clamp-3 text-ui">{span.quote}</p>}
      </div>
    </OnTop>
  );
}

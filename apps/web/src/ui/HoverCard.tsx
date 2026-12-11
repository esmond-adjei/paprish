"use client";

import { useEffect, useState } from "react";
import { useMapApi } from "@/canvas/api";
import { statusText } from "@/lib/describe";
import { type GraphIndex, TYPE_LABEL } from "@/lib/graph";
import { useMap } from "@/state/store";

const DELAY_MS = 300;
const WIDTH = 300;

/** DOM preview beside a hovered node at the zoom tiers where the card itself is too small to read. */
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
      const map = api.current;
      const r = map?.project(shown);
      const bounds = document.querySelector("[data-testid=canvas]")?.getBoundingClientRect();
      const tier = map?.tier();
      if (!r || !bounds || tier === "near" || tier === "close") {
        setPos(null);
      } else {
        const fitsRight = r.x + r.w + 12 + WIDTH <= bounds.right - 8;
        const left = Math.max(bounds.left + 8, fitsRight ? r.x + r.w + 12 : r.x - WIDTH - 12);
        const top = Math.min(Math.max(bounds.top + 8, r.y), bounds.bottom - 200);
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
    <div
      role="tooltip"
      data-testid="hover-card"
      className="pointer-events-none fixed z-20 border border-line-strong bg-surface px-4 py-3"
      style={{ left: pos.left, top: pos.top, width: WIDTH }}
    >
      <p className="eyebrow text-[11px]">
        {TYPE_LABEL[n.type]}
        {status ? ` · ${status}` : ""}
      </p>
      <p className="mt-1 text-[14px] leading-snug text-ink">{n.label}</p>
      {n.summary && <p className="mt-1.5 line-clamp-3 text-[13px] text-body">{n.summary}</p>}
      {span && <p className="quote mt-2 line-clamp-2 text-[13px]">{span.quote}</p>}
    </div>
  );
}

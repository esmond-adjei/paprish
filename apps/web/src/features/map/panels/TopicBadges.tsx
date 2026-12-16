"use client";

import type { LucideIcon } from "lucide-react";
import { type RefObject, useEffect, useRef } from "react";
import type { Point } from "@/components/Floating";
import { useMapApi } from "@/features/map/canvas/api";
import type { GraphIndex } from "@/lib/graph";

const SIZE = 18;
// Cards drawn smaller than this are too far away to carry a badge.
const MIN_WIDTH = 28;

/** A small button on the corner of some topics, for what the reader has there. */
export function TopicBadges<T>({
  index,
  topics,
  pane,
  icon: Icon,
  side = "right",
  testId,
  label,
  onOpen,
}: {
  index: GraphIndex;
  topics: ReadonlyMap<string, T[]>;
  pane: RefObject<HTMLElement | null>;
  icon: LucideIcon;
  side?: "left" | "right";
  testId: string;
  label: (items: T[], topic: string) => string;
  onOpen: (items: T[], at: Point) => void;
}) {
  const api = useMapApi();
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const ids = [...topics.keys()].filter((id) => index.byId.has(id));
  const key = ids.join(" ");

  useEffect(() => {
    if (!key) return;
    let raf = 0;
    const place = () => {
      const box = pane.current?.getBoundingClientRect();
      for (const [id, el] of buttons.current) {
        const r = api.current?.project(id);
        const on = box && r && r.w >= MIN_WIDTH;
        el.style.visibility = on ? "visible" : "hidden";
        if (on)
          el.style.transform = `translate(${r.x + (side === "right" ? r.w : 0) - box.left - SIZE / 2}px, ${r.y - box.top - SIZE / 2}px)`;
      }
      raf = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(raf);
  }, [key, api, pane, side]);

  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {ids.map((id) => {
        const items = topics.get(id) ?? [];
        const text = label(items, index.byId.get(id)?.label ?? "");
        return (
          <button
            key={id}
            ref={(el) => {
              if (el) buttons.current.set(id, el);
              else buttons.current.delete(id);
            }}
            type="button"
            data-testid={testId}
            aria-label={text}
            title={text}
            className="pointer-events-auto absolute top-0 left-0 grid place-items-center rounded-full border border-line-strong bg-surface text-accent shadow-sm hover:bg-hover"
            style={{ width: SIZE, height: SIZE, visibility: "hidden" }}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              onOpen(items, { x: r.left + r.width / 2, y: r.bottom });
            }}
          >
            <Icon className="size-2.5" strokeWidth={2} aria-hidden />
          </button>
        );
      })}
    </div>
  );
}

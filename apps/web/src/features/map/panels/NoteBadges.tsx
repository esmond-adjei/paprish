"use client";

import { NotebookPen } from "lucide-react";
import { type RefObject, useEffect, useRef } from "react";
import { useMapApi } from "@/features/map/canvas/api";
import type { GraphIndex } from "@/lib/graph";

const SIZE = 18;
// Cards drawn smaller than this are too far away to carry a badge.
const MIN_WIDTH = 28;

/** A mark on each topic the notes link with `@`, opening the notes where they do. */
export function NoteBadges({
  index,
  mentions,
  pane,
  onOpen,
}: {
  index: GraphIndex;
  mentions: ReadonlyMap<string, number[]>;
  pane: RefObject<HTMLElement | null>;
  onOpen: (block: number) => void;
}) {
  const api = useMapApi();
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const ids = [...mentions.keys()].filter((id) => index.byId.has(id));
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
          el.style.transform = `translate(${r.x + r.w - box.left - SIZE / 2}px, ${r.y - box.top - SIZE / 2}px)`;
      }
      raf = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(raf);
  }, [key, api, pane]);

  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {ids.map((id) => {
        const blocks = mentions.get(id) ?? [];
        const label = `In your notes${blocks.length > 1 ? `, ${blocks.length} places` : ""}: ${index.byId.get(id)?.label}`;
        return (
          <button
            key={id}
            ref={(el) => {
              if (el) buttons.current.set(id, el);
              else buttons.current.delete(id);
            }}
            type="button"
            data-testid="note-badge"
            aria-label={label}
            title={label}
            className="pointer-events-auto absolute top-0 left-0 grid place-items-center rounded-full border border-line-strong bg-surface text-accent shadow-sm hover:bg-hover"
            style={{ width: SIZE, height: SIZE, visibility: "hidden" }}
            onClick={() => blocks[0] !== undefined && onOpen(blocks[0])}
          >
            <NotebookPen className="size-2.5" strokeWidth={2} />
          </button>
        );
      })}
    </div>
  );
}

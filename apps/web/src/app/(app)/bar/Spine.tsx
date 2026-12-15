"use client";

import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";
import { ink } from "@/lib/palette";
import { chapterAt, minutes } from "@/lib/reading";
import { useAnnotationList } from "@/stores/annotations";
import type { Session } from "@/stores/focus";
import { useReading } from "@/stores/reading";
import type { Place } from "./usePlace";

// More pages than this share a segment, so a thesis still fits.
const SEGMENTS = 40;
const TICKS = 3;

/** The whole paper as a strip: how long each page took, its highlights, and where the reader is. */
export function Spine({
  paperId,
  place,
  session,
}: {
  paperId: string;
  place: Place;
  session: Session | null;
}) {
  const { page, of, pages, chapters, furthest } = place;
  const marks = useAnnotationList(paperId);
  const strip = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState<{ page: number; x: number } | null>(null);
  if (of < 2) return null;

  const size = Math.ceil(of / SEGMENTS);
  const most = Math.max(1, ...Object.values(pages));
  const goal = session?.goal.kind === "section" ? session.goal.chapter : null;
  const segments = Array.from({ length: Math.ceil(of / size) }, (_, i) => {
    const from = i * size + 1;
    const to = Math.min(of, from + size - 1);
    const within = (p: number) => from <= p && p <= to;
    const spent = Math.max(0, ...Object.entries(pages).map(([p, s]) => (within(+p) ? s : 0)));
    return {
      from,
      here: within(page),
      read: spent > 0 || from <= furthest,
      heat: 0.3 + 0.55 * (spent / most),
      colours: marks.filter((m) => within(m.page)).map((m) => m.color ?? "yellow"),
      goal: goal !== null && to >= goal.from && from <= goal.to,
    };
  });

  const go = (to: number) =>
    useReading.setState({ to: { paperId, page: Math.min(of, Math.max(1, to)) } });
  const pageAt = (e: PointerEvent) => {
    const box = strip.current?.getBoundingClientRect();
    if (!box) return null;
    const x = Math.min(box.width - 1, Math.max(0, e.clientX - box.left));
    return { page: Math.floor((x / box.width) * of) + 1, x };
  };
  const onKey = (e: KeyboardEvent) => {
    const to = {
      ArrowRight: page + 1,
      ArrowUp: page + 1,
      ArrowLeft: page - 1,
      ArrowDown: page - 1,
      PageUp: page + 5,
      PageDown: page - 5,
      Home: 1,
      End: of,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    go(to);
  };
  const about = (p: number) => {
    const count = marks.filter((m) => m.page === p).length;
    return [
      `Page ${p}`,
      chapterAt(chapters, p)?.title,
      count ? `${count} ${count === 1 ? "highlight" : "highlights"}` : null,
      pages[p] ? minutes(pages[p]) : null,
    ]
      .filter(Boolean)
      .join(" · ");
  };

  return (
    <div className="relative flex h-full min-w-16 flex-[0_1_24rem] items-center @max-[860px]:basis-60 @max-[600px]:basis-44 @max-[420px]:basis-28">
      <div
        ref={strip}
        role="slider"
        tabIndex={0}
        aria-label="Place in the paper"
        aria-valuemin={1}
        aria-valuemax={of}
        aria-valuenow={page}
        aria-valuetext={about(page)}
        onKeyDown={onKey}
        onPointerMove={(e) => setOver(pageAt(e))}
        onPointerLeave={() => setOver(null)}
        onClick={(e) => {
          const at = pageAt(e as unknown as PointerEvent);
          if (at) go(at.page);
        }}
        className="flex h-5 w-full cursor-pointer items-center gap-0.5 rounded-xs @max-[420px]:gap-px"
      >
        {segments.map((s) => (
          <span
            key={s.from}
            aria-hidden
            className="relative flex h-full min-w-0 flex-1 items-center"
          >
            <span
              data-here={s.here || undefined}
              className={`block w-full rounded-full transition-[height,opacity] duration-300 ${
                s.here ? "h-2.5 bg-accent" : s.read ? "h-1 bg-accent" : "h-1 bg-line-strong"
              }`}
              style={{ opacity: s.read && !s.here ? s.heat : undefined }}
            />
            {s.goal && <span className="absolute inset-x-0 bottom-0 h-px bg-accent" />}
            <span className="absolute inset-x-0 top-0 flex justify-center gap-0.5 @max-[600px]:hidden">
              {s.colours.slice(0, TICKS).map((c, i) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: ticks have no identity of their own
                  key={i}
                  className="size-[3px] rounded-full"
                  style={{ background: `color-mix(in oklab, ${ink(c)} 70%, var(--color-ink))` }}
                />
              ))}
            </span>
          </span>
        ))}
      </div>
      {over && (
        <span
          aria-hidden
          className="pointer-events-none absolute bottom-full z-1 mb-1.5 -translate-x-1/2 rounded-sm border border-line-strong bg-surface px-2 py-1 whitespace-nowrap text-ink shadow-overlay"
          style={{ left: over.x }}
        >
          {about(over.page)}
        </span>
      )}
    </div>
  );
}

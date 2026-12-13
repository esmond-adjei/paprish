"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Floating, type Point } from "@/components/Floating";
import type { ChatCitation } from "@/types/library";

const SHOW_MS = 120;
const HIDE_MS = 160;

/** A citation number; hovering or focusing it shows the sentence, clicking opens it in the PDF. */
export function Cite({
  cite,
  source,
  section,
  onOpen,
}: {
  cite: number;
  source: ChatCitation;
  section: string | null;
  onOpen?: () => void;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [at, setAt] = useState<Point | null>(null);

  const later = (fn: () => void, ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(fn, ms);
  };
  const show = () => {
    const r = button.current?.getBoundingClientRect();
    if (r) setAt({ x: r.left + r.width / 2, y: r.bottom - 6 });
  };
  const hide = () => setAt(null);

  useEffect(() => {
    if (!at) return;
    // The card is fixed to the window, so it would drift from its number as the chat scrolls.
    const away = () => setAt(null);
    window.addEventListener("scroll", away, true);
    return () => window.removeEventListener("scroll", away, true);
  }, [at]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={`Source ${cite}, page ${source.page}`}
        aria-describedby={at ? id : undefined}
        aria-disabled={!onOpen}
        className="mx-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent-pale px-1.5 align-[2px] font-sans text-[11px] leading-none text-accent hover:bg-accent hover:text-on-accent aria-disabled:cursor-default"
        onClick={() => onOpen?.()}
        onPointerEnter={() => later(show, SHOW_MS)}
        onPointerLeave={() => later(hide, HIDE_MS)}
        onFocus={show}
        onBlur={() => later(hide, HIDE_MS)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && at) {
            e.stopPropagation();
            hide();
          }
        }}
      >
        {cite}
      </button>
      {at && (
        <SourceCard
          id={id}
          cite={cite}
          quote={source.quote}
          page={source.page}
          section={section}
          at={at}
          onEnter={() => timer.current && clearTimeout(timer.current)}
          onLeave={() => later(hide, HIDE_MS)}
        />
      )}
    </>
  );
}

/** The sentence a chat answer cites, shown beside its number. */
export function SourceCard({
  id,
  cite,
  quote,
  page,
  section,
  at,
  onEnter,
  onLeave,
}: {
  id: string;
  cite: number;
  quote: string;
  page: number;
  section?: string | null;
  at: Point;
  onEnter: () => void;
  onLeave: () => void;
}) {
  return (
    <Floating
      at={at}
      width={360}
      id={id}
      role="tooltip"
      data-testid="source-card"
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
    >
      <div className="px-4 py-3">
        <p className="text-caption text-muted">
          Source {cite}, page {page}
          {section ? `, ${section}` : ""}
        </p>
        <blockquote className="mt-2 line-clamp-[10] font-serif text-reading leading-relaxed text-ink">
          “{quote}”
        </blockquote>
      </div>
    </Floating>
  );
}

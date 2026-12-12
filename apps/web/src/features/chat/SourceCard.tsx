"use client";

import { Floating, type Point } from "@/components/Floating";

/** The sentence a chat answer cites, shown beside its number. */
export function SourceCard({
  id,
  cite,
  quote,
  page,
  section,
  at,
  canOpen,
  onEnter,
  onLeave,
}: {
  id: string;
  cite: number;
  quote: string;
  page: number;
  section?: string | null;
  at: Point;
  canOpen: boolean;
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
        <p className="text-[12px] text-muted">
          Source {cite}, page {page}
          {section ? `, ${section}` : ""}
        </p>
        <blockquote className="mt-2 line-clamp-[10] font-serif text-[15px] leading-relaxed text-ink">
          “{quote}”
        </blockquote>
        {canOpen && (
          <p className="mt-2 text-[12px] text-muted">Click the number to see it in the PDF.</p>
        )}
      </div>
    </Floating>
  );
}

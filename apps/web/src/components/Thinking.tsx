"use client";

import { ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { MathText } from "@/components/MathText";
import { Dots } from "@/components/ui/Loading";

/** The model's reasoning: open and following along while it thinks, folded away once it answers. */
export function Thinking({ text, live }: { text: string; live: boolean }) {
  const [open, setOpen] = useState(live);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!live) setOpen(false);
  }, [live]);
  useEffect(() => {
    const el = body.current;
    if (live && el && text) el.scrollTop = el.scrollHeight;
  }, [live, text]);
  return (
    <div className="mb-3" data-testid="thinking">
      <button
        type="button"
        aria-expanded={open}
        className="-ml-1 flex h-control-sm items-center gap-1 px-1 text-caption text-muted hover:text-ink"
        onClick={() => setOpen((o) => !o)}
      >
        <ChevronRight
          className={`size-3.5 transition-transform ${open ? "rotate-90" : ""}`}
          strokeWidth={2}
        />
        {live ? (
          <span className="flex items-center gap-2">
            <Dots />
            <span className="shimmer">Thinking</span>
          </span>
        ) : (
          "Thought before answering"
        )}
      </button>
      {open && (
        <div
          ref={body}
          data-presence="open"
          className="mt-1 max-h-60 overflow-y-auto border-l-2 border-line pl-3 text-caption leading-relaxed whitespace-pre-wrap text-muted"
        >
          <MathText text={text.trim()} />
        </div>
      )}
    </div>
  );
}

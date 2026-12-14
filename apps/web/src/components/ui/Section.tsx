"use client";

import { ChevronRight } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

export interface SectionProps {
  title: string;
  count?: number;
  /** Controls on the header's right, outside the toggle. */
  actions?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  defaultOpen?: boolean;
  id?: string;
  children: ReactNode;
}

/** A titled part of a pane that folds away, like the sections of Zotero's item pane. */
export function Section({
  title,
  count,
  actions,
  open: controlled,
  onOpenChange,
  defaultOpen = true,
  id,
  children,
}: SectionProps) {
  const [own, setOwn] = useState(defaultOpen);
  const open = controlled ?? own;
  const body = useId();
  const toggle = () => {
    setOwn(!open);
    onOpenChange?.(!open);
  };
  return (
    <section id={id} aria-label={title} className="scroll-mt-2">
      <div className="flex h-control items-center gap-1 pr-2">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={body}
          onClick={toggle}
          className="flex h-full min-w-0 flex-1 items-center gap-1.5 pl-gutter text-left font-mono text-caption tracking-[0.08em] text-muted uppercase hover:text-ink"
        >
          <ChevronRight
            className={`-ml-1 size-3.5 shrink-0 transition-transform duration-150 ${open ? "rotate-90" : ""}`}
            strokeWidth={1.75}
            aria-hidden
          />
          <span className="fade-end">{title}</span>
          {count !== undefined && <span className="text-muted">{count}</span>}
        </button>
        {actions}
      </div>
      <div
        id={body}
        data-open={open}
        className="overflow-hidden transition-[height,visibility] transition-discrete duration-200 ease-(--ease) data-[open=false]:invisible data-[open=false]:h-0"
      >
        <div className="px-gutter pb-4">{children}</div>
      </div>
    </section>
  );
}

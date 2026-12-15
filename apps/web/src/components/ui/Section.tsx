"use client";

import { ChevronDown, type LucideIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

export interface SectionProps {
  title: string;
  icon?: LucideIcon;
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
  icon: Icon,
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
          className="flex h-full min-w-0 flex-1 items-center gap-1.5 pl-gutter text-left text-ui font-medium text-body hover:text-ink"
        >
          {Icon && <Icon className="size-4 shrink-0 text-icon" strokeWidth={1.75} aria-hidden />}
          <span className="fade-end">{title}</span>
          {count !== undefined && (
            <span className="font-normal text-muted tabular-nums">{count}</span>
          )}
          <ChevronDown
            className={`ml-auto size-4 shrink-0 text-icon transition-transform duration-150 ${open ? "rotate-180" : ""}`}
            strokeWidth={1.75}
            aria-hidden
          />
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

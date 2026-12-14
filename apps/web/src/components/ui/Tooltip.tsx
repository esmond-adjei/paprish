"use client";

import { type CSSProperties, type ReactNode, useId, useRef } from "react";
import { Kbd } from "./Kbd";

const SHOW_MS = 500;
const HIDE_MS = 120;

/** A label shown beside its anchor on hover after a pause, or at once on keyboard focus; Esc hides it. */
export function useTooltip(
  label: ReactNode,
  shortcut?: string,
  side: "below" | "right" | "left" = "below",
) {
  const name = `--tip-${useId().replace(/[^\w]/g, "")}`;
  const tip = useRef<HTMLSpanElement>(null);
  const timer = useRef(0);

  const show = (delay: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => tip.current?.showPopover(), delay);
  };
  const hide = (delay = 0) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => tip.current?.hidePopover(), delay);
  };

  const anchor = {
    className: "tooltip-anchor",
    style: { "--anchor": name } as CSSProperties,
    onPointerEnter: () => show(SHOW_MS),
    onPointerLeave: () => hide(HIDE_MS),
    onFocus: (e: { target: EventTarget }) => {
      if (e.target instanceof Element && e.target.matches(":focus-visible")) show(0);
    },
    onBlur: () => hide(),
    onPointerDown: () => hide(),
    onKeyDown: (e: { key: string }) => {
      if (e.key === "Escape") hide();
    },
  };

  const node = (
    <span
      ref={tip}
      popover="manual"
      aria-hidden
      data-side={side}
      style={{ "--anchor": name } as CSSProperties}
      onPointerEnter={() => window.clearTimeout(timer.current)}
      onPointerLeave={() => hide(HIDE_MS)}
      className="tooltip items-center gap-2 rounded-sm border border-line-strong bg-surface px-2 py-1 text-caption text-ink [&:popover-open]:flex"
    >
      {label}
      {shortcut && <Kbd>{shortcut}</Kbd>}
    </span>
  );

  return { anchor, node };
}

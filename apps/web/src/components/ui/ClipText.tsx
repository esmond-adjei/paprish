"use client";

import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

/** One faded line; when it does not fit, a click unfolds it to the whole text, wrapped, and another folds it. */
export function ClipText({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLElement>(null);
  const [clipped, setClipped] = useState(false);
  const [open, setOpen] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a span becomes a button once clipped, so the new element is watched instead
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const measure = () => {
      if (el.isConnected) setClipped(el.scrollWidth > el.clientWidth + 1);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [open, clipped]);

  if (!clipped && !open)
    return (
      <span ref={ref} className={`min-w-0 fade-end ${className}`}>
        {children}
      </span>
    );
  return (
    <button
      ref={ref as React.RefObject<HTMLButtonElement>}
      type="button"
      aria-expanded={open}
      title={open ? undefined : "Show it all"}
      onClick={() => setOpen(!open)}
      className={`min-w-0 cursor-pointer rounded-xs text-left ${open ? "break-words whitespace-normal" : "fade-end"} ${className}`}
    >
      {children}
    </button>
  );
}

"use client";

import { MoreHorizontal } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { iconButton } from "./iconButton";
import { usePresence } from "./ui/Presence";

const item =
  "flex w-full items-center gap-2.5 px-3 py-2 text-left text-[14px] text-ink no-underline hover:bg-hover focus-visible:bg-hover";

/** A button that opens a list of actions; closes on choice, outside click or Esc. */
export function Menu({
  label,
  children,
}: {
  label: string;
  children: (item: string) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const { mounted, state } = usePresence(open);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        type="button"
        className={iconButton}
        aria-label={label}
        title={label}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <MoreHorizontal className="size-[18px]" strokeWidth={1.75} />
      </button>
      {mounted && (
        // biome-ignore lint/a11y/noStaticElementInteractions: closes after any action inside is used
        // biome-ignore lint/a11y/useKeyWithClickEvents: the actions inside are real buttons and links
        <div
          data-presence={state}
          className="absolute top-full right-0 z-50 mt-1 w-60 border border-line-strong bg-surface py-1 shadow-overlay"
          onClick={() => setOpen(false)}
        >
          {children(item)}
        </div>
      )}
    </div>
  );
}

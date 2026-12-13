"use client";

import { MoreHorizontal } from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { IconButton } from "./ui/IconButton";
import { usePresence } from "./ui/Presence";

const item =
  "flex min-h-control w-full items-center gap-2.5 px-3 text-left text-ui text-ink no-underline hover:bg-hover focus-visible:bg-hover";

/** A button that opens a list of actions; closes on choice, outside click or Esc. */
export function Menu({
  label,
  size = "md",
  className = "",
  children,
}: {
  label: string;
  size?: "sm" | "md";
  className?: string;
  children: (item: string) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const { mounted, state } = usePresence(open);
  const anchor = { "--anchor": `--menu-${useId().replace(/[^\w-]/g, "")}` } as CSSProperties;

  // In the top layer, so a scrolling pane cannot clip it.
  useLayoutEffect(() => {
    if (mounted) list.current?.showPopover();
  }, [mounted]);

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
    <div ref={root} className="tooltip-anchor relative" style={anchor}>
      <IconButton
        ref={trigger}
        icon={MoreHorizontal}
        label={label}
        size={size}
        className={className}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      />
      {mounted && (
        // biome-ignore lint/a11y/noStaticElementInteractions: closes after any action inside is used
        // biome-ignore lint/a11y/useKeyWithClickEvents: the actions inside are real buttons and links
        <div
          ref={list}
          popover="manual"
          data-presence={state}
          style={anchor}
          className="anchored w-60 rounded-md border border-line-strong bg-surface py-1"
          onClick={() => setOpen(false)}
        >
          {children(item)}
        </div>
      )}
    </div>
  );
}

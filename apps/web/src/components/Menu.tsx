"use client";

import { ChevronRight, type LucideIcon, MoreHorizontal } from "lucide-react";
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
  "flex min-h-control w-full items-center gap-2.5 rounded-sm px-2.5 text-left text-ui text-ink no-underline hover:bg-hover focus-visible:bg-hover";

/** The same item, tinted red under the pointer or focus, for deleting. */
export const menuDanger = (item: string) =>
  item.replace(
    "hover:bg-hover focus-visible:bg-hover",
    "hover:bg-danger-pale hover:text-danger focus-visible:bg-danger-pale focus-visible:text-danger [&:focus-visible>svg]:text-danger [&:hover>svg]:text-danger",
  );

/** A button that opens a list of actions; closes on choice, outside click or Esc. */
export function Menu({
  label,
  icon = MoreHorizontal,
  size = "md",
  className = "",
  children,
}: {
  label: string;
  icon?: LucideIcon;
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
        icon={icon}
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
          className="anchored w-60 rounded-md border border-line-strong bg-surface p-1"
          onClick={() => setOpen(false)}
        >
          {children(item)}
        </div>
      )}
    </div>
  );
}

/** An item that opens a second list beside its menu: under the pointer, on a click, or with the arrow keys. */
export function SubMenu({
  label,
  icon: Icon,
  item,
  children,
}: {
  label: string;
  icon: LucideIcon;
  item: string;
  children: (item: string) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const timer = useRef(0);
  const anchor = { "--anchor": `--sub-${useId().replace(/[^\w-]/g, "")}` } as CSSProperties;

  useLayoutEffect(() => {
    if (open) list.current?.showPopover();
  }, [open]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const show = () => {
    window.clearTimeout(timer.current);
    setOpen(true);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(false), 200);
  };
  const enter = () => {
    show();
    requestAnimationFrame(() =>
      list.current?.querySelector<HTMLElement>("button:not(:disabled), a")?.focus(),
    );
  };

  return (
    <div onPointerEnter={show} onPointerLeave={hide}>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        style={anchor}
        className={`tooltip-anchor ${item} aria-expanded:bg-hover`}
        onClick={(e) => {
          e.stopPropagation();
          if (open) setOpen(false);
          else enter();
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
          e.preventDefault();
          enter();
        }}
      >
        <Icon className="size-4 text-icon" />
        <span className="flex-1">{label}</span>
        <ChevronRight className="size-4 text-icon" />
      </button>
      {open && (
        // biome-ignore lint/a11y/noStaticElementInteractions: arrow keys step back to the parent item
        <div
          ref={list}
          popover="manual"
          data-side="start"
          style={anchor}
          className="anchored w-56 rounded-md border border-line-strong bg-surface p-1"
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            setOpen(false);
            trigger.current?.focus();
          }}
        >
          {children(item)}
        </div>
      )}
    </div>
  );
}

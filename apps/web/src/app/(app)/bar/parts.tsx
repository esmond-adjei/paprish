"use client";

import {
  type ButtonHTMLAttributes,
  type CSSProperties,
  type ReactNode,
  type Ref,
  type ToggleEvent,
  useEffect,
  useId,
  useState,
} from "react";
import { useTooltip } from "@/components/ui/Tooltip";

/** The bar's height is fixed, so everything in it is one line; more room is found in a popover above. */
const BUTTON =
  "inline-flex h-5 shrink-0 items-center gap-1.5 rounded-xs px-1.5 whitespace-nowrap hover:bg-hover hover:text-ink aria-expanded:bg-hover aria-expanded:text-ink";

export const ICON = "size-3.5 shrink-0";

interface BarButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  shortcut?: string;
}

export function BarButton({
  label,
  shortcut,
  className = "",
  style,
  children,
  ...rest
}: BarButtonProps) {
  const { anchor, node } = useTooltip(label, shortcut);
  return (
    <>
      <button
        type="button"
        {...anchor}
        {...rest}
        style={{ ...anchor.style, ...style }}
        className={`${anchor.className} ${BUTTON} ${className}`}
      >
        <span className="sr-only">{label}</span>
        {children}
      </button>
      {node}
    </>
  );
}

/** A bar button whose details open above the bar. */
export function BarPopover({
  label,
  button,
  align = "end",
  className = "",
  panel,
  onOpen,
  onClose,
  wide = false,
  children,
}: {
  label: string;
  button: ReactNode;
  align?: "start" | "end";
  className?: string;
  panel?: Ref<HTMLDivElement>;
  onOpen?: () => void;
  onClose?: () => void;
  wide?: boolean;
  children: ReactNode;
}) {
  const id = `bar-${useId().replace(/[^\w-]/g, "")}`;
  const anchor = { "--anchor": `--${id}` } as CSSProperties;
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={label}
        style={anchor}
        className={`tooltip-anchor ${BUTTON} ${className}`}
      >
        <span className="sr-only">{label}</span>
        {button}
      </button>
      <div
        ref={panel}
        id={id}
        popover="auto"
        role="dialog"
        aria-label={label}
        data-align={align}
        style={anchor}
        onToggle={(e: ToggleEvent<HTMLDivElement>) => {
          const opening = e.newState === "open";
          setOpen(opening);
          if (opening) onOpen?.();
          else onClose?.();
        }}
        className={`anchored ${wide ? "w-96" : "w-72"} rounded-md whitespace-normal border border-line-strong bg-surface p-3 text-ui text-body`}
      >
        {open && children}
      </div>
    </>
  );
}

export function Facts({ rows }: { rows: [string, string | null][] }) {
  return (
    <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
      {rows
        .filter(([, value]) => value !== null)
        .map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="text-muted">{name}</dt>
            <dd className="text-right text-ink tabular-nums">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

/** The time now, each second while something on the bar is running. */
export function useNow(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  return now;
}

"use client";

import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { useTooltip } from "./Tooltip";

const SIZE = {
  sm: ["size-control-sm", "size-3.5"],
  /** A small box with a full-size glyph, to sit beside a `tab` segmented control. */
  tab: ["size-control-sm", "size-4"],
  md: ["size-control", "size-4"],
  lg: ["size-control-lg", "size-[18px]"],
} as const;

export interface IconButtonProps extends Omit<ComponentProps<"button">, "children" | "aria-label"> {
  icon: LucideIcon;
  /** Read by screen readers and shown as the tooltip. */
  label: string;
  /** Shown in the tooltip, as written, and announced through aria-keyshortcuts. */
  shortcut?: string;
  /** Marks a toggle as on. */
  pressed?: boolean;
  size?: keyof typeof SIZE;
  /** For deleting, the one place red is used. */
  danger?: boolean;
  /** Where the tooltip opens; "right" suits vertical rails. */
  tooltipSide?: "below" | "right" | "left";
}

export function IconButton({
  icon: Icon,
  label,
  shortcut,
  pressed,
  size = "md",
  danger = false,
  tooltipSide = "below",
  className = "",
  type = "button",
  style,
  ...rest
}: IconButtonProps) {
  const { anchor, node } = useTooltip(label, shortcut, tooltipSide);
  const [box, glyph] = SIZE[size];
  return (
    <>
      <button
        type={type}
        aria-label={label}
        aria-pressed={pressed}
        aria-keyshortcuts={shortcut?.replace(/ /g, "+")}
        {...anchor}
        {...rest}
        style={{ ...anchor.style, ...style }}
        className={`${anchor.className} inline-flex shrink-0 items-center justify-center rounded-sm active:bg-pressed ${danger ? "text-body hover:bg-danger-pale hover:text-danger focus-visible:text-danger" : "text-body hover:bg-hover hover:text-ink"} disabled:pointer-events-none disabled:opacity-50 aria-pressed:bg-active aria-pressed:text-ink ${box} ${className}`}
      >
        <Icon className={glyph} strokeWidth={1.75} aria-hidden />
      </button>
      {node}
    </>
  );
}

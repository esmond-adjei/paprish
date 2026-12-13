"use client";

import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { useTooltip } from "./Tooltip";

/** Container widths below which the label gives way to the icon; the nearest @container decides. */
const NARROW = {
  sm: {
    label: "hidden @min-[32rem]:inline",
    icon: "@min-[32rem]:hidden",
    pad: "px-2 @min-[32rem]:px-3",
  },
  md: {
    label: "hidden @min-[48rem]:inline",
    icon: "@min-[48rem]:hidden",
    pad: "px-2 @min-[48rem]:px-3",
  },
};

export interface ToggleButtonProps extends Omit<ComponentProps<"button">, "children"> {
  pressed: boolean;
  children: string;
  /** Shown instead of the label when the container is narrow. */
  icon?: LucideIcon;
  /** How narrow the container gets before only the icon shows. */
  narrow?: keyof typeof NARROW;
  /** Shown in the tooltip with the label, as written, and announced through aria-keyshortcuts. */
  shortcut?: string;
  /** Extra words for the tooltip, such as how to use the mode it turns on. */
  tip?: string;
}

/** A labelled on and off button; in a row they act as a switch between modes. */
export function ToggleButton({
  pressed,
  icon: Icon,
  narrow = "sm",
  shortcut,
  tip,
  className = "",
  style,
  children,
  ...rest
}: ToggleButtonProps) {
  const { anchor, node } = useTooltip(tip ?? children, shortcut);
  const withTip = Boolean(shortcut || tip || Icon);
  const fit = Icon ? NARROW[narrow] : null;
  return (
    <>
      <button
        type="button"
        aria-pressed={pressed}
        aria-keyshortcuts={shortcut}
        aria-label={Icon ? children : undefined}
        {...(withTip ? anchor : {})}
        {...rest}
        style={withTip ? { ...anchor.style, ...style } : style}
        className={`${withTip ? anchor.className : ""} inline-flex h-control shrink-0 items-center rounded-sm ${fit?.pad ?? "px-3"} text-caption whitespace-nowrap text-body hover:bg-hover hover:text-ink active:bg-pressed aria-pressed:bg-selected aria-pressed:text-accent ${className}`}
      >
        {Icon && <Icon className={`size-4 ${fit?.icon}`} strokeWidth={1.75} aria-hidden />}
        <span className={fit?.label}>{children}</span>
      </button>
      {withTip && node}
    </>
  );
}

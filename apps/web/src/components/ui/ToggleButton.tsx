"use client";

import type { ComponentProps, ReactNode } from "react";
import { useTooltip } from "./Tooltip";

export interface ToggleButtonProps extends Omit<ComponentProps<"button">, "children"> {
  pressed: boolean;
  children: ReactNode;
  /** Shown in the tooltip with the label, as written, and announced through aria-keyshortcuts. */
  shortcut?: string;
  /** Extra words for the tooltip, such as how to use the mode it turns on. */
  tip?: ReactNode;
}

/** A labelled on and off button; in a row they act as a switch between modes. */
export function ToggleButton({
  pressed,
  shortcut,
  tip,
  className = "",
  style,
  children,
  ...rest
}: ToggleButtonProps) {
  const { anchor, node } = useTooltip(tip ?? children, shortcut);
  const withTip = Boolean(shortcut || tip);
  return (
    <>
      <button
        type="button"
        aria-pressed={pressed}
        aria-keyshortcuts={shortcut}
        {...(withTip ? anchor : {})}
        {...rest}
        style={withTip ? { ...anchor.style, ...style } : style}
        className={`${withTip ? anchor.className : ""} inline-flex h-control shrink-0 items-center px-3 text-caption whitespace-nowrap text-body hover:bg-hover hover:text-ink active:bg-pressed aria-pressed:bg-selected aria-pressed:text-accent ${className}`}
      >
        {children}
      </button>
      {withTip && node}
    </>
  );
}

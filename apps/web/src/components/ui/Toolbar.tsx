"use client";

import type { KeyboardEvent, ReactNode } from "react";

const FOCUSABLE = "button:not(:disabled), a[href], input, [tabindex='0']";

export interface ToolbarProps {
  label: string;
  orientation?: "horizontal" | "vertical";
  className?: string;
  children: ReactNode;
}

/** A labelled group of controls; arrow keys move between them. */
export function Toolbar({
  label,
  orientation = "horizontal",
  className = "",
  children,
}: ToolbarProps) {
  const keys =
    orientation === "horizontal" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = keys.indexOf(e.key);
    if (step < 0 || (e.target as HTMLElement).tagName === "INPUT") return;
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    e.preventDefault();
    items[(at + (step ? 1 : -1) + items.length) % items.length]?.focus();
  };
  return (
    <div
      role="toolbar"
      aria-label={label}
      aria-orientation={orientation}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className={`flex ${orientation === "vertical" ? "flex-col" : "items-center"} gap-0.5 ${className}`}
    >
      {children}
    </div>
  );
}

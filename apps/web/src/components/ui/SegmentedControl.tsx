"use client";

import type { LucideIcon } from "lucide-react";
import { useId } from "react";

export interface Segment<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
}

export interface SegmentedControlProps<T extends string> {
  label: string;
  options: Segment<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: "sm" | "md";
}

/** One choice from a few, built on native radios: Tab enters it, arrow keys move the choice. */
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  size = "md",
}: SegmentedControlProps<T>) {
  const name = useId();
  const height = size === "sm" ? "h-control-sm text-caption" : "h-control text-ui";
  return (
    <fieldset className="inline-flex shrink-0 border border-line-strong bg-surface p-0.5">
      <legend className="sr-only">{label}</legend>
      {options.map((o) => {
        const Icon = o.icon;
        return (
          <label
            key={o.value}
            className={`inline-flex cursor-pointer items-center gap-1.5 px-2.5 text-body outline-accent outline-offset-2 select-none hover:bg-hover hover:text-ink has-checked:bg-selected has-checked:text-accent has-focus-visible:outline-2 ${height}`}
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={o.value === value}
              onChange={() => onChange(o.value)}
              className="sr-only"
            />
            {Icon && <Icon className="size-4" strokeWidth={1.75} aria-hidden />}
            {o.label}
          </label>
        );
      })}
    </fieldset>
  );
}

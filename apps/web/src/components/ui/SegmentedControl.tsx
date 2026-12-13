"use client";

import type { LucideIcon } from "lucide-react";
import { useId } from "react";
import { useTooltip } from "./Tooltip";

export interface Segment<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
}

export interface SegmentedControlProps<T extends string> {
  label: string;
  options: Segment<T>[];
  /** Null when none of the options describes the current state. */
  value: T | null;
  onChange: (value: T) => void;
  /** Small segments show only their icon, with the label in a tooltip, like small buttons. */
  size?: "sm" | "md";
}

function Option<T extends string>({
  option,
  name,
  checked,
  small,
  onChange,
}: {
  option: Segment<T>;
  name: string;
  checked: boolean;
  small: boolean;
  onChange: () => void;
}) {
  const iconOnly = small && !!option.icon;
  const { anchor, node } = useTooltip(option.label);
  const Icon = option.icon;
  return (
    <>
      <label
        {...(iconOnly ? anchor : {})}
        className={`${iconOnly ? anchor.className : ""} inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-sm text-body outline-accent outline-offset-2 select-none hover:bg-hover hover:text-ink has-checked:bg-selected has-checked:text-accent has-focus-visible:outline-2 ${
          small ? "h-control-sm text-caption" : "h-control text-ui"
        } ${iconOnly ? "w-control-sm" : "px-2.5"}`}
      >
        <input
          type="radio"
          name={name}
          value={option.value}
          checked={checked}
          onChange={onChange}
          aria-label={iconOnly ? option.label : undefined}
          className="sr-only"
        />
        {Icon && <Icon className="size-4" strokeWidth={1.75} aria-hidden />}
        {!iconOnly && option.label}
      </label>
      {iconOnly && node}
    </>
  );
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
  return (
    <fieldset className="inline-flex shrink-0 rounded-md border border-line-strong bg-surface p-0.5">
      <legend className="sr-only">{label}</legend>
      {options.map((o) => (
        <Option
          key={o.value}
          option={o}
          name={name}
          checked={o.value === value}
          small={size === "sm"}
          onChange={() => onChange(o.value)}
        />
      ))}
    </fieldset>
  );
}

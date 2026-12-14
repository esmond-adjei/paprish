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
  /** Small and icon segments show only their icon, with the label in a tooltip; icon ones match icon buttons. */
  size?: Size;
}

/** `tab` is for a framed group: a short segment with its icon and name. */
type Size = "sm" | "md" | "icon" | "tab";

function Option<T extends string>({
  option,
  name,
  checked,
  size,
  onChange,
}: {
  option: Segment<T>;
  name: string;
  checked: boolean;
  size: Size;
  onChange: () => void;
}) {
  const small = size === "sm";
  const iconOnly = (size === "sm" || size === "icon") && !!option.icon;
  const { anchor, node } = useTooltip(option.label);
  const Icon = option.icon;
  return (
    <>
      <label
        {...(iconOnly ? anchor : {})}
        className={`${iconOnly ? anchor.className : ""} inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-sm text-body outline-accent outline-offset-2 select-none hover:bg-hover hover:text-ink has-checked:bg-active has-checked:text-ink has-focus-visible:outline-2 ${
          size === "tab"
            ? "h-control-sm px-2 text-caption font-medium has-checked:shadow-[0_1px_2px_rgb(0_0_0/0.25)]"
            : small
              ? "h-control-sm text-caption"
              : "h-control text-ui"
        } ${size === "tab" ? "" : iconOnly ? (small ? "w-control-sm" : "w-control") : "px-2.5"}`}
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

/** One choice from a few, on native radios; unframed so it lines up with buttons beside it. */
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  size = "md",
}: SegmentedControlProps<T>) {
  const name = useId();
  return (
    <fieldset className="inline-flex shrink-0 items-center gap-0.5">
      <legend className="sr-only">{label}</legend>
      {options.map((o) => (
        <Option
          key={o.value}
          option={o}
          name={name}
          checked={o.value === value}
          size={size}
          onChange={() => onChange(o.value)}
        />
      ))}
    </fieldset>
  );
}

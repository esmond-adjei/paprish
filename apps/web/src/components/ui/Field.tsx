import { Search } from "lucide-react";
import { type ComponentProps, type InputHTMLAttributes, useId } from "react";
import { Kbd } from "./Kbd";

const INPUT =
  "h-control w-full min-w-0 rounded-sm border border-edge bg-surface px-3 text-ui text-ink placeholder:text-muted disabled:opacity-50";

export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  /** Keeps the label for screen readers only, when the context already names the field. */
  hideLabel?: boolean;
  hint?: string;
}

export function TextField({ label, hideLabel, hint, className = "", ...rest }: TextFieldProps) {
  const id = useId();
  return (
    <div className={`grid gap-1.5 ${className}`}>
      <label htmlFor={id} className={hideLabel ? "sr-only" : "text-caption text-muted"}>
        {label}
      </label>
      <input
        id={id}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className={INPUT}
        {...rest}
      />
      {hint && (
        <p id={`${id}-hint`} className="text-caption text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

export interface SearchFieldProps extends ComponentProps<"input"> {
  label: string;
  shortcut?: string;
}

/** A search box with its icon and, when it has one, the shortcut that focuses it. */
export function SearchField({ label, shortcut, className = "", ...rest }: SearchFieldProps) {
  return (
    <div className={`relative ${className}`}>
      <Search
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-icon"
        strokeWidth={1.75}
        aria-hidden
      />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        className={`${INPUT} pl-8 ${shortcut ? "pr-14" : ""}`}
        {...rest}
      />
      {shortcut && (
        <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2">
          <Kbd>{shortcut}</Kbd>
        </span>
      )}
    </div>
  );
}

import { Search } from "lucide-react";
import { type ComponentProps, type InputHTMLAttributes, useCallback, useId, useRef } from "react";
import { SEARCH_KEY, useSearchKey } from "@/lib/searchKey";
import { Kbd } from "./Kbd";

const INPUT =
  "h-control w-full min-w-0 rounded-sm border border-edge bg-surface px-3 text-ui text-ink outline-none placeholder:text-muted focus:border-accent disabled:opacity-50";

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
  /** Hides the shortcut where the field is too narrow to show it. */
  plain?: boolean;
}

/** A search box that Ctrl K focuses while the reader is in the nearest `data-search-scope` around it. */
export function SearchField({ label, plain, className = "", ref, ...rest }: SearchFieldProps) {
  const box = useRef<HTMLDivElement>(null);
  const region = useCallback(
    () => box.current?.closest("[data-search-scope]") ?? document.body,
    [],
  );
  useSearchKey(region, () => box.current?.querySelector("input")?.select());
  return (
    <div ref={box} className={`relative ${className}`}>
      <Search
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-icon"
        strokeWidth={1.75}
        aria-hidden
      />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        aria-keyshortcuts="Control+K Meta+K"
        className={`${INPUT} pl-8 ${plain ? "" : "pr-14"}`}
        ref={ref}
        {...rest}
      />
      {!plain && (
        <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2">
          <Kbd>{SEARCH_KEY}</Kbd>
        </span>
      )}
    </div>
  );
}

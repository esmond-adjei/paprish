"use client";

import { ArrowDown, ArrowDownUp, ArrowUp, Check } from "lucide-react";
import { type CSSProperties, useId } from "react";
import type { Key, Sorting } from "./PaperTable";

const FIELDS: { key: Key; label: string; up: string; down: string }[] = [
  { key: "added", label: "Date added", up: "Oldest first", down: "Newest first" },
  { key: "title", label: "Title", up: "A to Z", down: "Z to A" },
  { key: "authors", label: "First author", up: "A to Z", down: "Z to A" },
  { key: "year", label: "Year", up: "Oldest first", down: "Newest first" },
  { key: "venue", label: "Venue", up: "A to Z", down: "Z to A" },
  { key: "type", label: "Type", up: "A to Z", down: "Z to A" },
  { key: "pages", label: "Length", up: "Shortest first", down: "Longest first" },
  { key: "read", label: "Reading progress", up: "Least read first", down: "Most read first" },
  { key: "map", label: "Map", up: "A to Z", down: "Z to A" },
];

/** Sorts the list and the gallery; the table sorts from its own headers, on the same setting. */
export function SortMenu({
  sorting,
  onChange,
}: {
  sorting: Sorting;
  onChange: (next: Sorting) => void;
}) {
  const uid = useId().replace(/[^\w]/g, "");
  const anchor = { "--anchor": `--sort-${uid}` } as CSSProperties;
  const field = FIELDS.find((f) => f.key === sorting.sort) ?? FIELDS[0];
  if (!field) return null;
  const Way = sorting.desc ? ArrowDown : ArrowUp;
  const way = sorting.desc ? field.down : field.up;

  return (
    <>
      <button
        type="button"
        popoverTarget={`sort-${uid}`}
        aria-label={`Sort papers: ${field.label}, ${way.toLowerCase()}`}
        title="Sort papers"
        style={anchor}
        className="tooltip-anchor flex h-control-sm items-center gap-1.5 rounded-sm pr-1.5 pl-2 text-caption text-body hover:bg-hover hover:text-ink aria-expanded:bg-active aria-expanded:text-ink"
      >
        <ArrowDownUp className="size-4 text-icon" strokeWidth={1.75} aria-hidden />
        <span className="@max-3xl:hidden">{field.label}</span>
        <Way className="size-3.5 text-muted" strokeWidth={2} aria-hidden />
      </button>
      <div
        id={`sort-${uid}`}
        popover="auto"
        style={anchor}
        className="anchored w-60 rounded-md border border-line-strong bg-surface py-1 text-body"
      >
        <fieldset>
          <legend className="px-3 pt-1.5 pb-1 text-caption text-muted">Sort by</legend>
          {FIELDS.map((f) => (
            <label
              key={f.key}
              className="flex min-h-control cursor-pointer items-center gap-2.5 px-3 text-ui text-ink hover:bg-hover has-focus-visible:bg-hover"
            >
              <input
                type="radio"
                name={`sort-by-${uid}`}
                className="peer sr-only"
                checked={f.key === sorting.sort}
                onChange={() => onChange({ sort: f.key, desc: f.key === "added" })}
              />
              <Check
                className="size-4 text-accent opacity-0 peer-checked:opacity-100"
                strokeWidth={2.25}
                aria-hidden
              />
              {f.label}
            </label>
          ))}
        </fieldset>
        <fieldset className="mt-1 grid grid-cols-2 gap-1 border-t border-line px-2 pt-2 pb-1">
          <legend className="sr-only">Order</legend>
          {[false, true].map((desc) => (
            <label
              key={String(desc)}
              className="flex h-control-sm cursor-pointer items-center justify-center gap-1.5 rounded-sm text-caption text-muted hover:bg-hover hover:text-ink has-checked:bg-active has-checked:text-ink has-focus-visible:ring-2 has-focus-visible:ring-accent"
            >
              <input
                type="radio"
                name={`sort-way-${uid}`}
                className="sr-only"
                checked={sorting.desc === desc}
                onChange={() => onChange({ ...sorting, desc })}
              />
              {desc ? (
                <ArrowDown className="size-3.5" strokeWidth={2} aria-hidden />
              ) : (
                <ArrowUp className="size-3.5" strokeWidth={2} aria-hidden />
              )}
              {desc ? field.down : field.up}
            </label>
          ))}
        </fieldset>
      </div>
    </>
  );
}

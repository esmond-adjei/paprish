"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { Menu } from "@/components/Menu";
import { Checkbox } from "@/components/ui/Checkbox";
import { Skeleton } from "@/components/ui/Loading";
import { readTo, useReadTo } from "@/lib/readTo";
import type { PaperRecord } from "@/types/library";
import { PAPER_DRAG } from "./folders";
import { ReadBar } from "./PaperRow";
import { isReading, MapBadge, mapBadge, Pick } from "./parts";

type Key = "title" | "authors" | "year" | "venue" | "map" | "pages" | "read" | "added";
interface Column {
  key: Key;
  label: string;
  width: number;
  value: (p: PaperRecord) => string | number;
  align?: "right";
}

const author = (p: PaperRecord) => {
  const first = p.authors?.[0];
  if (!first) return "";
  const surname = first.split(/\s+/).at(-1) ?? first;
  return (p.authors?.length ?? 0) > 1 ? `${surname} et al.` : surname;
};

const added = new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeStyle: "short" });

export const COLUMNS: Column[] = [
  { key: "title", label: "Title", width: 420, value: (p) => p.title },
  { key: "authors", label: "Authors", width: 150, value: author },
  { key: "year", label: "Year", width: 64, value: (p) => p.year ?? "", align: "right" },
  { key: "venue", label: "Venue", width: 160, value: (p) => p.venue ?? "" },
  { key: "map", label: "Map", width: 128, value: (p) => mapBadge(p)?.[1] ?? "" },
  { key: "pages", label: "Pages", width: 64, value: (p) => p.page_count ?? "", align: "right" },
  {
    key: "read",
    label: "Read",
    width: 96,
    value: (p) => {
      const r = readTo(p.id, p.page_count);
      return r ? r.page / r.of : "";
    },
  },
  { key: "added", label: "Added", width: 150, value: (p) => p.created_at },
];

const STORE = "paprish.table";
const MIN = 48;

interface Saved {
  sort: Key;
  desc: boolean;
  widths: Partial<Record<Key, number>>;
}

function compare(col: Column, a: PaperRecord, b: PaperRecord): number {
  const x = col.value(a);
  const y = col.value(b);
  // Blank cells sort last either way, as in a reference manager.
  if (x === "" || y === "") return x === y ? 0 : x === "" ? 1 : -1;
  return typeof x === "number" && typeof y === "number"
    ? x - y
    : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" });
}

/** A sortable table of papers with resizable columns; double-click or Enter opens one. */
export function PaperTable({
  papers,
  chosen,
  onChoose,
  onChooseAll,
  selected,
  onSelect,
  onOpen,
  menu,
}: {
  papers: PaperRecord[];
  chosen: ReadonlySet<string>;
  onChoose: (id: string) => void;
  onChooseAll: (on: boolean) => void;
  selected: string | null;
  onSelect: (id: string) => void;
  onOpen: (paper: PaperRecord) => void;
  menu: (paper: PaperRecord, item: string) => ReactNode;
}) {
  const [saved, setSaved] = useState<Saved>({ sort: "added", desc: true, widths: {} });
  const body = useRef<HTMLTableSectionElement>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORE);
      if (raw) setSaved((s) => ({ ...s, ...JSON.parse(raw) }));
    } catch {}
  }, []);
  const save = (next: Saved) => {
    setSaved(next);
    localStorage.setItem(STORE, JSON.stringify(next));
  };

  const col = COLUMNS.find((c) => c.key === saved.sort) ?? COLUMNS[0];
  const rows = [...papers].sort((a, b) => {
    if (!col) return 0;
    const order = compare(col, a, b);
    const blank = col.value(a) === "" || col.value(b) === "";
    return saved.desc && !blank ? -order : order;
  });
  const width = (c: Column) => saved.widths[c.key] ?? c.width;

  const sortBy = (key: Key) =>
    save({ ...saved, sort: key, desc: saved.sort === key ? !saved.desc : key === "added" });

  const resize = (c: Column) => (e: PointerEvent<HTMLSpanElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const start = e.clientX;
    const from = width(c);
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    let latest = saved;
    const move = (ev: globalThis.PointerEvent) => {
      latest = {
        ...saved,
        widths: { ...saved.widths, [c.key]: Math.max(MIN, from + ev.clientX - start) },
      };
      setSaved(latest);
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      save(latest);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };

  const open = onOpen;
  const selecting = chosen.size > 0;
  const onKey = (e: KeyboardEvent<HTMLTableRowElement>, i: number) => {
    const p = rows[i];
    if (!p) return;
    if (e.key === "Enter") return open(p);
    const next = e.key === "ArrowDown" ? i + 1 : e.key === "ArrowUp" ? i - 1 : null;
    if (next === null || !rows[next]) return;
    e.preventDefault();
    onSelect(rows[next].id);
    (body.current?.children[next] as HTMLElement | undefined)?.focus();
  };

  const TITLE_MIN = 240;
  const total =
    40 +
    COLUMNS.reduce(
      (s, c) => s + (c.key === "title" ? (saved.widths.title ?? TITLE_MIN) : width(c)),
      0,
    ) +
    40;
  return (
    <div data-testid="paper-table">
      <table className="w-full table-fixed border-collapse text-ui" style={{ minWidth: total }}>
        <colgroup>
          <col style={{ width: 40 }} />
          {COLUMNS.map((c) => (
            // The title takes whatever width is left until it is resized by hand.
            <col key={c.key} style={{ width: c.key === "title" ? saved.widths.title : width(c) }} />
          ))}
          <col style={{ width: 40 }} />
        </colgroup>
        <thead className="sticky top-0 z-10 bg-surface text-caption text-muted">
          <tr className="h-control border-b border-line text-left">
            <th scope="col" className="pl-2 font-normal">
              {selecting ? (
                <Checkbox
                  aria-label="Choose all"
                  checked={chosen.size === papers.length}
                  onChange={(e) => onChooseAll(e.target.checked)}
                />
              ) : (
                <span className="sr-only">Choose</span>
              )}
            </th>
            {COLUMNS.map((c) => (
              <th
                key={c.key}
                scope="col"
                aria-sort={
                  saved.sort === c.key ? (saved.desc ? "descending" : "ascending") : undefined
                }
                className="relative p-0 font-normal"
              >
                <button
                  type="button"
                  className={`flex h-control w-full items-center gap-1 px-2 hover:bg-hover hover:text-ink ${c.align === "right" ? "justify-end" : ""} ${saved.sort === c.key ? "text-ink" : ""}`}
                  onClick={() => sortBy(c.key)}
                >
                  <span className="truncate">{c.label}</span>
                  {saved.sort === c.key &&
                    (saved.desc ? (
                      <ChevronDown className="size-3.5 shrink-0" strokeWidth={2} />
                    ) : (
                      <ChevronUp className="size-3.5 shrink-0" strokeWidth={2} />
                    ))}
                </button>
                <span
                  aria-hidden
                  className="absolute top-0 -right-1 z-10 h-full w-2 cursor-col-resize after:absolute after:inset-y-2 after:left-1 after:w-px after:bg-line hover:after:bg-accent"
                  onPointerDown={resize(c)}
                  onDoubleClick={() => {
                    const { [c.key]: _, ...rest } = saved.widths;
                    save({ ...saved, widths: rest });
                  }}
                />
              </th>
            ))}
            <th scope="col" className="sticky right-0 bg-surface">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody ref={body}>
          {rows.map((p, i) => {
            const active = selected === p.id;
            const reading = isReading(p);
            return (
              <tr
                key={p.id}
                tabIndex={0}
                aria-selected={active}
                data-on={active || undefined}
                data-presence="open"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(PAPER_DRAG, p.id);
                  e.dataTransfer.effectAllowed = "move";
                }}
                onClick={(e) => {
                  if (!(e.target as Element).closest("label")) onSelect(p.id);
                }}
                onDoubleClick={() => open(p)}
                onKeyDown={(e) => onKey(e, i)}
                className="group h-row cursor-default border-b border-line outline-none select-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset data-on:bg-selected"
              >
                <td className="pl-2">
                  <Pick
                    paper={p}
                    selecting={selecting}
                    checked={chosen.has(p.id)}
                    onChange={() => onChoose(p.id)}
                  />
                </td>
                {COLUMNS.map((c) => {
                  const v = c.value(p);
                  const text = c.key === "added" && v ? added.format(new Date(v)) : String(v);
                  if (c.key === "map")
                    return (
                      <td key={c.key} className="truncate px-2">
                        <MapBadge paper={p} />
                      </td>
                    );
                  if (c.key === "read")
                    return (
                      <td key={c.key} className="px-2 text-caption text-muted">
                        <ReadCell paper={p} />
                      </td>
                    );
                  if (c.key === "authors" && reading && !text)
                    return (
                      <td key={c.key} className="px-2">
                        <Skeleton className="h-3 w-20" />
                      </td>
                    );
                  return (
                    <td
                      key={c.key}
                      className={`truncate px-2 ${
                        c.align === "right"
                          ? "text-right font-mono text-caption text-muted tabular-nums"
                          : c.key === "title"
                            ? reading
                              ? "text-muted"
                              : "text-ink"
                            : c.key === "added"
                              ? "text-caption text-muted"
                              : "text-body"
                      }`}
                      title={c.key === "title" ? text : undefined}
                    >
                      {text}
                    </td>
                  );
                })}
                {/* biome-ignore lint/a11y/useKeyWithClickEvents: only keeps a menu click from selecting the row */}
                <td
                  className="sticky right-0 bg-surface group-hover:bg-hover group-data-on:bg-selected"
                  onClick={(e) => e.stopPropagation()}
                >
                  <Menu
                    label={`Actions for ${p.title}`}
                    size="sm"
                    className="opacity-0 group-hover:opacity-100 group-data-on:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
                  >
                    {(item) => menu(p, item)}
                  </Menu>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ReadCell({ paper }: { paper: PaperRecord }) {
  const read = useReadTo(paper.id, paper.page_count);
  return read && <ReadBar read={read} />;
}

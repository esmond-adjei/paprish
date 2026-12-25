"use client";

import { ChevronDown, ChevronUp, GripVertical } from "lucide-react";
import {
  type KeyboardEvent,
  type MouseEvent,
  memo,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Menu } from "@/components/Menu";
import { Checkbox } from "@/components/ui/Checkbox";
import { Skeleton } from "@/components/ui/Loading";
import { readTo, useReadTo } from "@/lib/readTo";
import type { PaperRecord } from "@/types/library";
import { PAPER_DRAG } from "./folderPaths";
import { kindOf } from "./kinds";
import { ReadBar } from "./PaperRow";
import { isReading, MapBadge, mapBadge, Pick } from "./parts";

export type Key =
  | "title"
  | "type"
  | "authors"
  | "year"
  | "venue"
  | "map"
  | "pages"
  | "read"
  | "added";
interface Column {
  key: Key;
  label: string;
  width: number;
  value: (p: PaperRecord) => string | number;
  align?: "right";
}

export const authorShort = (p: PaperRecord) => {
  const first = p.authors?.[0];
  if (!first) return "";
  const surname = first.split(/\s+/).at(-1) ?? first;
  return (p.authors?.length ?? 0) > 1 ? `${surname} et al.` : surname;
};

const added = new Intl.DateTimeFormat(undefined, { dateStyle: "short" });
const addedAt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export const COLUMNS: Column[] = [
  { key: "title", label: "Title", width: 240, value: (p) => p.title },
  { key: "type", label: "Type", width: 140, value: (p) => kindOf(p).label },
  { key: "authors", label: "Authors", width: 150, value: authorShort },
  { key: "year", label: "Year", width: 64, value: (p) => p.year ?? "", align: "right" },
  { key: "venue", label: "Venue", width: 150, value: (p) => p.venue ?? "" },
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
  { key: "added", label: "Added", width: 88, value: (p) => p.created_at },
];

const STORE = "paprish.table";
const MIN = 48;

interface Saved {
  widths: Partial<Record<Key, number>>;
  hidden: Key[];
  /** Columns after the title, in the order they show. */
  order: Key[];
}

export interface Sorting {
  sort: Key;
  desc: boolean;
}

/** Sorts on one column; blank cells go last in either direction. */
export function sortPapers(papers: PaperRecord[], { sort, desc }: Sorting): PaperRecord[] {
  const col = COLUMNS.find((c) => c.key === sort) ?? COLUMNS[0];
  if (!col) return papers;
  return [...papers].sort((a, b) => {
    const order = compare(col, a, b);
    const blank = col.value(a) === "" || col.value(b) === "";
    return desc && !blank ? -order : order;
  });
}

/** Clicking the sorted column again flips it; dates start newest first. */
export const nextSorting = (now: Sorting, key: Key): Sorting => ({
  sort: key,
  desc: now.sort === key ? !now.desc : key === "added",
});

const ordered = (order: Key[]) => {
  const rest = COLUMNS.filter((c) => c.key !== "title");
  const known = order.flatMap((k) => rest.filter((c) => c.key === k));
  return [...known, ...rest.filter((c) => !order.includes(c.key))];
};

const menuItem =
  "flex min-h-control w-full cursor-pointer items-center gap-2.5 px-3 text-left text-ui text-ink hover:bg-hover has-focus-visible:bg-hover";

/** Opened by a right click on the header: a tick for each column but the title, which always shows; drag the grips, or Alt and the arrows, to reorder. */
function ColumnMenu({
  at,
  hidden,
  columns,
  onToggle,
  onOrder,
  onClose,
}: {
  at: { x: number; y: number };
  hidden: Key[];
  columns: Column[];
  onToggle: (key: Key) => void;
  onOrder: (order: Key[]) => void;
  onClose: () => void;
}) {
  const root = useRef<HTMLFieldSetElement>(null);
  const [place, setPlace] = useState(at);
  const [held, setHeld] = useState<Key | null>(null);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    el.showPopover();
    const box = el.getBoundingClientRect();
    setPlace({
      x: Math.max(4, Math.min(at.x, innerWidth - box.width - 4)),
      y: Math.max(4, Math.min(at.y, innerHeight - box.height - 4)),
    });
    el.querySelector("input")?.focus();
  }, [at]);
  useEffect(() => {
    const onDown = (e: globalThis.PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [onClose]);

  const keys = columns.map((c) => c.key);
  const move = (key: Key, to: number) => {
    const from = keys.indexOf(key);
    if (from < 0 || to < 0 || to >= keys.length || to === from) return;
    const next = keys.filter((k) => k !== key);
    next.splice(to, 0, key);
    onOrder(next);
  };

  const drag = (key: Key) => (e: PointerEvent<HTMLSpanElement>) => {
    e.preventDefault();
    setHeld(key);
    const over = (ev: globalThis.PointerEvent) => {
      const rows = [...(root.current?.querySelectorAll<HTMLElement>("[data-column]") ?? [])];
      const now = rows.map((r) => r.dataset.column as Key);
      const others = rows.filter((r) => r.dataset.column !== key);
      const to = others.findIndex((r) => {
        const box = r.getBoundingClientRect();
        return ev.clientY < box.top + box.height / 2;
      });
      const next = others.map((r) => r.dataset.column as Key);
      next.splice(to < 0 ? next.length : to, 0, key);
      if (next.join() !== now.join()) onOrder(next);
    };
    const end = () => {
      setHeld(null);
      window.removeEventListener("pointermove", over);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    // On the window, as moving the held row in the page ends any pointer capture it has.
    window.addEventListener("pointermove", over);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  return (
    <fieldset
      ref={root}
      popover="manual"
      style={{ left: place.x, top: place.y, right: "auto", bottom: "auto", margin: 0 }}
      className="fixed w-56 rounded-md border border-line-strong bg-surface py-1 text-body shadow-(--overlay-shadow) select-none"
    >
      <legend className="sr-only">Columns to show, in order</legend>
      <p className="px-3 pt-1 pb-1.5 text-caption text-muted">Drag to reorder</p>
      {columns.map((c, i) => (
        <div
          key={c.key}
          data-column={c.key}
          className={`flex items-center pl-1 transition-colors ${held === c.key ? "bg-selected" : ""}`}
        >
          <span
            aria-hidden
            onPointerDown={drag(c.key)}
            className="grid h-control w-5 shrink-0 cursor-grab touch-none place-items-center text-icon hover:text-ink active:cursor-grabbing"
          >
            <GripVertical className="size-3.5" strokeWidth={1.75} />
          </span>
          <label className={`${menuItem} pl-1.5`}>
            <input
              type="checkbox"
              className="size-4 cursor-pointer"
              checked={!hidden.includes(c.key)}
              aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
              onChange={() => onToggle(c.key)}
              onKeyDown={(e) => {
                if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                e.preventDefault();
                const input = e.currentTarget;
                move(c.key, i + (e.key === "ArrowUp" ? -1 : 1));
                requestAnimationFrame(() => input.focus());
              }}
            />
            {c.label}
          </label>
        </div>
      ))}
    </fieldset>
  );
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

/** The column that stays in view; the cells beside it fade under it while the table is wider than its pane. */
const EDGE =
  "sticky right-0 before:pointer-events-none before:absolute before:inset-y-0 before:right-full before:w-(--fade-end) before:bg-inherit before:[mask-image:linear-gradient(to_right,transparent,black)] before:[animation:fade-when-clipped_linear_both] before:[animation-timeline:scroll(nearest_inline)]";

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
  sorting,
  onSort,
}: {
  papers: PaperRecord[];
  sorting: Sorting;
  onSort: (key: Key) => void;
  chosen: ReadonlySet<string>;
  onChoose: (id: string) => void;
  onChooseAll: (on: boolean) => void;
  selected: string | null;
  onSelect: (id: string) => void;
  onOpen: (paper: PaperRecord) => void;
  menu: (paper: PaperRecord, item: string) => ReactNode;
}) {
  const [saved, setSaved] = useState<Saved>({ widths: {}, hidden: [], order: [] });
  // While an edge is dragged; `least` keeps the table from shrinking under a scrolled view.
  const [held, setHeld] = useState<{ widths: Saved["widths"]; least: number } | null>(null);
  const [columnMenu, setColumnMenu] = useState<{ x: number; y: number } | null>(null);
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

  const shown = useMemo(
    () => [
      ...COLUMNS.filter((c) => c.key === "title"),
      ...ordered(saved.order).filter((c) => !saved.hidden.includes(c.key)),
    ],
    [saved.order, saved.hidden],
  );
  const rows = papers;
  const widths = held?.widths ?? saved.widths;
  const width = (c: Column) => widths[c.key] ?? c.width;
  const sortBy = onSort;

  /** Moves only the dragged edge: every column is first fixed at the width it shows, so none gives way. */
  const resize = (c: Column) => (e: PointerEvent<HTMLSpanElement>) => {
    const el = e.currentTarget;
    const sheet = el.closest("table");
    if (e.button !== 0 || !sheet) return;
    e.preventDefault();
    e.stopPropagation();
    const cells = [...sheet.querySelectorAll<HTMLElement>("th[data-key]")];
    const widths = Object.fromEntries(
      cells.map((th) => [th.dataset.key, Math.round(th.getBoundingClientRect().width)]),
    ) as Partial<Record<Key, number>>;
    const start = e.clientX;
    const from = widths[c.key] ?? width(c);
    const least = sheet.offsetWidth;
    const pull = (now: number) => {
      widths[c.key] = Math.max(MIN, now);
      setHeld({ widths: { ...widths }, least });
    };
    let moved = false;
    const move = (ev: globalThis.PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - start) < 3) return;
      moved = true;
      pull(Math.round(from + ev.clientX - start));
    };
    const end = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("lostpointercapture", end);
      setHeld(null);
      if (moved) save({ ...saved, widths: { ...saved.widths, ...widths } });
    };
    el.setPointerCapture(e.pointerId);
    el.addEventListener("pointermove", move);
    el.addEventListener("lostpointercapture", end);
  };

  const open = onOpen;
  const selecting = chosen.size > 0;
  const ticked = rows.filter((p) => chosen.has(p.id)).length;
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
  const latest = useRef({ onSelect, onOpen, onChoose, menu, onKey });
  latest.current = { onSelect, onOpen, onChoose, menu, onKey };
  const [act] = useState<RowActions>(() => ({
    select: (id) => latest.current.onSelect(id),
    open: (paper) => latest.current.onOpen(paper),
    key: (e, i) => latest.current.onKey(e, i),
    choose: (id) => latest.current.onChoose(id),
    menu: (paper, item) => latest.current.menu(paper, item),
  }));

  const toggleColumn = (key: Key) =>
    save({
      ...saved,
      hidden: saved.hidden.includes(key)
        ? saved.hidden.filter((k) => k !== key)
        : [...saved.hidden, key],
    });
  const openColumnMenu = (e: MouseEvent) => {
    e.preventDefault();
    // A context menu key press has no pointer position, so the menu opens under the header cell.
    const cell = (e.target as Element).closest("th")?.getBoundingClientRect();
    setColumnMenu(
      e.clientX || e.clientY
        ? { x: e.clientX, y: e.clientY }
        : { x: cell?.left ?? 0, y: cell?.bottom ?? 0 },
    );
  };

  const total = 40 + shown.reduce((s, c) => s + width(c), 0) + 40;
  return (
    <div data-testid="paper-table">
      <table
        className="w-full table-fixed border-collapse text-ui"
        style={{ minWidth: Math.max(total, held?.least ?? 0) }}
      >
        <colgroup>
          <col style={{ width: 40 }} />
          {shown.map((c) => (
            // The title takes whatever width is left until it is resized by hand.
            <col key={c.key} style={{ width: c.key === "title" ? widths.title : width(c) }} />
          ))}
          {/* Once the title has a width, the last column takes the slack instead. */}
          <col style={{ width: widths.title === undefined ? 40 : undefined }} />
        </colgroup>
        <thead className="sticky top-0 z-10 bg-surface text-caption text-muted">
          <tr className="h-control border-b border-line text-left" onContextMenu={openColumnMenu}>
            <th
              scope="col"
              className="pl-2 font-normal"
              ref={(el) => {
                const box = el?.querySelector("input");
                if (box) box.indeterminate = ticked > 0 && ticked < rows.length;
              }}
            >
              {selecting ? (
                <Checkbox
                  aria-label="Choose all"
                  checked={ticked > 0 && ticked === rows.length}
                  onChange={(e) => onChooseAll(e.target.checked)}
                />
              ) : (
                <span className="sr-only">Choose</span>
              )}
            </th>
            {shown.map((c) => (
              <th
                key={c.key}
                data-key={c.key}
                scope="col"
                aria-sort={
                  sorting.sort === c.key ? (sorting.desc ? "descending" : "ascending") : undefined
                }
                className="relative p-0 font-normal"
              >
                <button
                  type="button"
                  className={`flex h-control w-full items-center gap-1 px-2 hover:bg-hover hover:text-ink ${c.align === "right" ? "justify-end" : ""} ${sorting.sort === c.key ? "text-ink" : ""}`}
                  onClick={() => sortBy(c.key)}
                >
                  <span className="fade-end">{c.label}</span>
                  {sorting.sort === c.key &&
                    (sorting.desc ? (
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
            <th scope="col" className={`${EDGE} bg-surface`}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody ref={body}>
          {rows.map((p, i) => (
            <Row
              key={p.id}
              paper={p}
              index={i}
              active={selected === p.id}
              checked={chosen.has(p.id)}
              selecting={selecting}
              columns={shown}
              act={act}
            />
          ))}
        </tbody>
      </table>
      {columnMenu && (
        <ColumnMenu
          at={columnMenu}
          hidden={saved.hidden}
          columns={ordered(saved.order)}
          onToggle={toggleColumn}
          onOrder={(order) => save({ ...saved, order })}
          onClose={() => setColumnMenu(null)}
        />
      )}
    </div>
  );
}

interface RowActions {
  select: (id: string) => void;
  open: (paper: PaperRecord) => void;
  key: (e: KeyboardEvent<HTMLTableRowElement>, i: number) => void;
  choose: (id: string) => void;
  menu: (paper: PaperRecord, item: string) => ReactNode;
}

/** Re-renders only when its own paper, place or state changes; a tab switch re-renders the table. */
const Row = memo(function Row({
  paper: p,
  index: i,
  active,
  checked,
  selecting,
  columns,
  act,
}: {
  paper: PaperRecord;
  index: number;
  active: boolean;
  checked: boolean;
  selecting: boolean;
  columns: Column[];
  act: RowActions;
}) {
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
        if (!(e.target as Element).closest("label")) act.select(p.id);
      }}
      onDoubleClick={() => act.open(p)}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget) act.key(e, i);
      }}
      className="group h-row cursor-default border-b border-line outline-none select-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset data-on:bg-selected"
    >
      <td className="pl-2">
        <Pick paper={p} selecting={selecting} checked={checked} onChange={() => act.choose(p.id)} />
      </td>
      {columns.map((c) => {
        const v = c.value(p);
        const text = c.key === "added" && v ? added.format(new Date(v)) : String(v);
        if (c.key === "map")
          return (
            <td key={c.key} className="fade-end px-2">
              <MapBadge paper={p} />
            </td>
          );
        if (c.key === "read")
          return (
            <td key={c.key} className="overflow-hidden px-2 text-caption text-muted">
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
            className={`fade-end px-2 ${
              c.align === "right"
                ? "text-right text-caption text-muted tabular-nums"
                : c.key === "title"
                  ? reading
                    ? "text-muted"
                    : "text-ink"
                  : c.key === "added" || c.key === "type"
                    ? "text-caption text-muted"
                    : "text-body"
            }`}
            title={
              c.key === "title"
                ? text
                : c.key === "added" && v
                  ? addedAt.format(new Date(v))
                  : undefined
            }
          >
            {text}
          </td>
        );
      })}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: only keeps a menu click from selecting the row */}
      <td
        className={`${EDGE} bg-surface pr-1 text-right group-hover:bg-hover group-data-on:bg-selected`}
        onClick={(e) => e.stopPropagation()}
      >
        <Menu
          label={`Actions for ${p.title}`}
          size="sm"
          className="opacity-0 group-hover:opacity-100 group-data-on:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
        >
          {(item) => act.menu(p, item)}
        </Menu>
      </td>
    </tr>
  );
});

function ReadCell({ paper }: { paper: PaperRecord }) {
  const read = useReadTo(paper.id, paper.page_count);
  return read && <ReadBar read={read} fill />;
}

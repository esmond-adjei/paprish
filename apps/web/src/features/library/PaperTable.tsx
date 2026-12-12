"use client";

import { ChevronDown, ChevronUp, FileText } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { Menu } from "@/components/Menu";
import { needsMap } from "@/lib/api";
import type { PaperRecord } from "@/types/library";
import { PAPER_DRAG } from "./folders";

type Key = "title" | "authors" | "year" | "venue" | "pages" | "added";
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
  { key: "pages", label: "Pages", width: 64, value: (p) => p.page_count ?? "", align: "right" },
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

/** A dense, sortable table of papers with resizable columns; double-click or Enter opens one. */
export function PaperTable({
  papers,
  chosen,
  onChoose,
  menu,
}: {
  papers: PaperRecord[];
  chosen: ReadonlySet<string>;
  onChoose: (id: string) => void;
  menu: (paper: PaperRecord, item: string) => ReactNode;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState<Saved>({ sort: "added", desc: true, widths: {} });
  const [selected, setSelected] = useState<string | null>(null);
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

  const open = (p: PaperRecord) => router.push(`/p/${p.id}`);
  const onKey = (e: KeyboardEvent<HTMLTableRowElement>, i: number) => {
    const p = rows[i];
    if (!p) return;
    if (e.key === "Enter") return open(p);
    const next = e.key === "ArrowDown" ? i + 1 : e.key === "ArrowUp" ? i - 1 : null;
    if (next === null || !rows[next]) return;
    e.preventDefault();
    setSelected(rows[next].id);
    (body.current?.children[next] as HTMLElement | undefined)?.focus();
  };

  const TITLE_MIN = 240;
  const total =
    32 +
    COLUMNS.reduce(
      (s, c) => s + (c.key === "title" ? (saved.widths.title ?? TITLE_MIN) : width(c)),
      0,
    ) +
    40;
  return (
    <div className="overflow-x-auto border-y border-line" data-testid="paper-table">
      <table className="w-full table-fixed border-collapse text-[13px]" style={{ minWidth: total }}>
        <colgroup>
          <col style={{ width: 32 }} />
          {COLUMNS.map((c) => (
            // The title takes whatever width is left until it is resized by hand.
            <col key={c.key} style={{ width: c.key === "title" ? saved.widths.title : width(c) }} />
          ))}
          <col style={{ width: 40 }} />
        </colgroup>
        <thead>
          <tr className="h-8 border-b border-line text-left text-muted">
            <th scope="col" aria-label="Choose for a map" />
            {COLUMNS.map((c) => (
              <th
                key={c.key}
                scope="col"
                aria-sort={
                  saved.sort === c.key ? (saved.desc ? "descending" : "ascending") : undefined
                }
                className="relative border-l border-line p-0 font-normal first-of-type:border-l-0"
              >
                <button
                  type="button"
                  className={`flex h-8 w-full items-center gap-1 px-2 hover:bg-hover hover:text-ink ${c.align === "right" ? "justify-end" : ""} ${saved.sort === c.key ? "text-ink" : ""}`}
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
                  className="absolute top-0 -right-1 z-10 h-full w-2 cursor-col-resize"
                  onPointerDown={resize(c)}
                  onDoubleClick={() => {
                    const { [c.key]: _, ...rest } = saved.widths;
                    save({ ...saved, widths: rest });
                  }}
                />
              </th>
            ))}
            <th scope="col" aria-label="Actions" className="border-l border-line" />
          </tr>
        </thead>
        <tbody ref={body}>
          {rows.map((p, i) => {
            const active = selected === p.id;
            return (
              <tr
                key={p.id}
                tabIndex={0}
                aria-selected={active}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(PAPER_DRAG, p.id);
                  e.dataTransfer.effectAllowed = "move";
                }}
                onClick={() => setSelected(p.id)}
                onDoubleClick={() => open(p)}
                onKeyDown={(e) => onKey(e, i)}
                className={`h-7 cursor-default outline-none select-none ${
                  active
                    ? "bg-accent text-on-accent"
                    : i % 2
                      ? "bg-surface text-body hover:bg-hover"
                      : "text-body hover:bg-hover"
                } focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset`}
              >
                <td className="text-center">
                  {needsMap(p) && (
                    <input
                      type="checkbox"
                      className="size-3.5 align-middle accent-[var(--accent)]"
                      checked={chosen.has(p.id)}
                      onChange={() => onChoose(p.id)}
                      onClick={(e) => e.stopPropagation()}
                      onDoubleClick={(e) => e.stopPropagation()}
                      aria-label={`Choose ${p.title} for a map`}
                    />
                  )}
                </td>
                {COLUMNS.map((c) => {
                  const v = c.value(p);
                  const text = c.key === "added" && v ? added.format(new Date(v)) : String(v);
                  return (
                    <td
                      key={c.key}
                      className={`truncate px-2 ${c.align === "right" ? "text-right font-mono text-[12px]" : ""} ${
                        c.key === "title" ? (active ? "" : "text-ink") : ""
                      }`}
                      title={c.key === "title" ? text : undefined}
                    >
                      {c.key === "title" ? (
                        <span className="flex min-w-0 items-center gap-1.5">
                          <FileText
                            className={`size-3.5 shrink-0 ${active ? "" : "text-icon"}`}
                            strokeWidth={1.75}
                          />
                          <span className="truncate">{text}</span>
                        </span>
                      ) : (
                        text
                      )}
                    </td>
                  );
                })}
                {/* biome-ignore lint/a11y/useKeyWithClickEvents: only keeps a menu click from selecting the row */}
                <td className="text-center" onClick={(e) => e.stopPropagation()}>
                  <span className="inline-block scale-90">
                    <Menu label={`Actions for ${p.title}`}>{(item) => menu(p, item)}</Menu>
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

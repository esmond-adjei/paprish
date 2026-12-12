"use client";

import { X } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { primarySelection, useMap } from "@/features/map/store";
import { ancestors, type GraphIndex, isFailed, isUnverified, TYPE_LABEL } from "@/lib/graph";
import { plainMath } from "@/lib/math";
import { nodeColour } from "./colour";

interface Row {
  id: string;
  depth: number;
  hasChildren: boolean;
}

/** The accessible mirror of the canvas: the contains tree as an ARIA tree, synced with selection. */
export function Outline({
  index,
  open: visible,
  panel = false,
}: {
  index: GraphIndex;
  open: boolean;
  /** In its own dock panel, whose tab already names and closes it. */
  panel?: boolean;
}) {
  const root = index.graph.root_id;
  const primary = useMap(primarySelection);
  const selected = useMap((s) => s.selected);
  const hideFailed = useMap((s) => s.hideFailed);
  const [expanded, setExpanded] = useState(() => new Set([root]));
  const [active, setActive] = useState(root);
  const tree = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!primary || !index.byId.has(primary)) return;
    setExpanded((prev) => {
      const need = ancestors(index, primary).filter((a) => !prev.has(a));
      return need.length ? new Set([...prev, ...need]) : prev;
    });
    setActive(primary);
  }, [primary, index]);

  useEffect(() => {
    if (!primary) return;
    const el = tree.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(primary)}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [primary]);

  const kids = (id: string) =>
    (index.children.get(id) ?? []).filter((c) => {
      const n = index.byId.get(c);
      return n && !(hideFailed && isFailed(n));
    });

  const rows: Row[] = [];
  const walk = (id: string, depth: number) => {
    const children = kids(id);
    rows.push({ id, depth, hasChildren: children.length > 0 });
    if (expanded.has(id)) for (const c of children) walk(c, depth + 1);
  };
  walk(root, 1);

  const setOpen = (id: string, open: boolean) =>
    setExpanded((prev) => {
      if (prev.has(id) === open) return prev;
      const next = new Set(prev);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });

  const focusRow = (id: string) => {
    setActive(id);
    useMap.getState().select(id, { fly: true });
    requestAnimationFrame(() =>
      tree.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus(),
    );
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = rows.findIndex((r) => r.id === active);
    const row = rows[i];
    if (!row) return;
    const go = (r: Row | undefined) => {
      if (!r) return;
      e.preventDefault();
      focusRow(r.id);
    };
    switch (e.key) {
      case "ArrowDown":
        return go(rows[i + 1]);
      case "ArrowUp":
        return go(rows[i - 1]);
      case "Home":
        return go(rows[0]);
      case "End":
        return go(rows.at(-1));
      case "ArrowRight":
        e.preventDefault();
        if (row.hasChildren && !expanded.has(row.id)) setOpen(row.id, true);
        else if (row.hasChildren) go(rows[i + 1]);
        return;
      case "ArrowLeft": {
        e.preventDefault();
        if (expanded.has(row.id) && row.hasChildren) return setOpen(row.id, false);
        const parent = index.parent.get(row.id);
        return go(rows.find((r) => r.id === parent));
      }
      case "Enter":
        e.preventDefault();
        useMap.getState().select(row.id, { fly: true });
        useMap.getState().focusInspector();
        return;
      case " ":
        e.preventDefault();
        useMap.getState().select(row.id, { fly: true, additive: e.shiftKey });
        return;
    }
  };

  const render = (id: string, depth: number) => {
    const n = index.byId.get(id);
    if (!n) return null;
    const children = kids(id);
    const open = expanded.has(id);
    const isSel = selected.includes(id);
    return (
      // biome-ignore lint/a11y/useKeyWithClickEvents: the tree element handles keys for every item (roving tabindex)
      <div
        key={id}
        role="treeitem"
        aria-level={depth}
        aria-selected={isSel}
        aria-expanded={children.length ? open : undefined}
        tabIndex={visible && id === active ? 0 : -1}
        data-id={id}
        className="outline-none focus-visible:[&>div]:outline-2 focus-visible:[&>div]:-outline-offset-2 focus-visible:[&>div]:outline-accent"
        onClick={(e) => {
          e.stopPropagation();
          setActive(id);
          useMap.getState().select(id, { fly: true, additive: e.shiftKey });
        }}
      >
        <div
          className={`flex min-h-8 items-start gap-1 pr-3 text-[14px] leading-5 ${isSel ? "bg-accent text-on-accent" : "text-body hover:bg-hover"}`}
          style={{ paddingLeft: 4 + (depth - 1) * 14 }}
        >
          <button
            type="button"
            tabIndex={-1}
            aria-hidden
            className={`mt-1.5 size-4 shrink-0 font-mono leading-4 ${children.length ? "" : "invisible"} ${isSel ? "text-on-accent" : "text-icon"}`}
            onClick={(e) => {
              e.stopPropagation();
              setOpen(id, !open);
            }}
          >
            {open ? "-" : "+"}
          </button>
          <span className="flex min-w-0 items-start gap-2 py-1.5">
            <span
              className="mt-[6px] size-2 shrink-0 rounded-full"
              style={{ background: isSel ? "currentColor" : nodeColour(index, id) }}
              aria-hidden
            />
            <span
              className={
                isUnverified(n) && !isSel
                  ? "underline decoration-dashed decoration-line-strong underline-offset-4"
                  : ""
              }
            >
              <span className="sr-only">{TYPE_LABEL[n.type]}: </span>
              {plainMath(n.label)}
            </span>
          </span>
        </div>
        {open && children.length > 0 && (
          // biome-ignore lint/a11y/useSemanticElements: the ARIA tree pattern nests items in role="group"
          <div role="group">{children.map((c) => render(c, depth + 1))}</div>
        )}
      </div>
    );
  };

  return (
    <nav aria-label="Outline" className="flex h-full min-h-0 flex-col">
      <div
        className={
          panel ? "sr-only" : "flex shrink-0 items-center border-b border-line py-2 pr-2 pl-4"
        }
      >
        <h2 className="eyebrow flex-1" id="outline-label">
          Outline
        </h2>
        <button
          hidden={panel}
          type="button"
          aria-label="Hide outline"
          tabIndex={visible ? 0 : -1}
          className="flex size-8 items-center justify-center text-icon hover:bg-hover hover:text-ink"
          onClick={() => useMap.getState().setOutline(false)}
        >
          <X className="size-[18px]" strokeWidth={1.75} />
        </button>
      </div>
      <div
        ref={tree}
        role="tree"
        aria-labelledby="outline-label"
        aria-multiselectable="true"
        className="min-h-0 flex-1 overflow-y-auto py-1"
        onKeyDown={onKey}
        data-testid="outline"
      >
        {render(root, 1)}
      </div>
    </nav>
  );
}

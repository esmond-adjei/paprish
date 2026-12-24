"use client";

import { ChevronRight, PanelLeftClose } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { IconButton } from "@/components/ui/IconButton";
import { primarySelection, useMap, useMapStore } from "@/features/map/store";
import { ancestors, type GraphIndex, isFailed, isUnverified, TYPE_LABEL } from "@/lib/graph";
import { plainMath } from "@/lib/math";
import { nodeColour } from "./colour";

const PAD = 6;
const INDENT = 16;
const CHEVRON = 16;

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
  /** Under a dock window title row, which already names it and opens and closes it. */
  panel?: boolean;
}) {
  const map = useMapStore();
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

  // Folding can hide the active row; the tree must still take Tab and arrow keys.
  const shown = new Set(rows.map((r) => r.id));
  const at = [active, ...ancestors(index, active)].find((id) => shown.has(id)) ?? root;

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
    map.getState().select(id, { fly: true });
    requestAnimationFrame(() =>
      tree.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus(),
    );
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = rows.findIndex((r) => r.id === at);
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
        map.getState().select(row.id, { fly: true });
        map.getState().focusInspector();
        return;
      case " ":
        e.preventDefault();
        map.getState().select(row.id, { fly: true, additive: e.shiftKey });
        return;
    }
  };

  const onPath = new Set(
    primary && index.byId.has(primary) ? [...ancestors(index, primary), primary] : [],
  );

  // Thread lines: each item hangs from its parent's chevron, and the path to the selected topic is drawn in the accent.
  const render = (id: string, depth: number, last = true, lit = { elbow: false, trunk: false }) => {
    const n = index.byId.get(id);
    if (!n) return null;
    const children = kids(id);
    const open = expanded.has(id);
    const isSel = selected.includes(id);
    const pad = PAD + (depth - 1) * INDENT;
    const joint = pad - INDENT + CHEVRON / 2;
    const shown = open && children.length > 0;
    const litAt = children.findIndex((c) => onPath.has(c));
    return (
      // biome-ignore lint/a11y/useKeyWithClickEvents: the tree element handles keys for every item (roving tabindex)
      <div
        key={id}
        role="treeitem"
        aria-level={depth}
        aria-selected={isSel}
        aria-expanded={children.length ? open : undefined}
        tabIndex={visible && id === at ? 0 : -1}
        data-id={id}
        className="relative outline-none focus-visible:[&>[data-row]]:outline-2 focus-visible:[&>[data-row]]:-outline-offset-2 focus-visible:[&>[data-row]]:outline-accent"
        onClick={(e) => {
          e.stopPropagation();
          setActive(id);
          map.getState().select(id, { fly: true, additive: e.shiftKey });
        }}
      >
        <div
          data-row
          className={`relative flex min-h-8 items-start gap-1 pr-3 text-ui leading-5 ${isSel ? "bg-accent text-on-accent" : "text-body hover:bg-hover"}`}
          style={{ paddingLeft: pad }}
        >
          {children.length > 0 ? (
            <button
              type="button"
              tabIndex={-1}
              aria-hidden
              className={`mt-2 grid size-4 shrink-0 place-items-center ${isSel ? "text-on-accent" : "text-icon hover:bg-pressed hover:text-ink"}`}
              onClick={(e) => {
                e.stopPropagation();
                setOpen(id, !open);
              }}
            >
              <ChevronRight
                className={`size-3.5 transition-transform duration-150 ${open ? "rotate-90" : ""}`}
                strokeWidth={2}
              />
            </button>
          ) : (
            <span className="size-4 shrink-0" aria-hidden />
          )}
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
          {shown && (
            <span
              aria-hidden
              className={`absolute top-6 bottom-0 w-px ${litAt >= 0 ? "bg-accent" : "bg-line-strong"}`}
              style={{ left: pad + CHEVRON / 2 }}
            />
          )}
        </div>
        {depth > 1 && (
          <>
            {!last && (
              <span
                aria-hidden
                className={`pointer-events-none absolute top-0 bottom-0 border-l ${lit.trunk ? "border-accent" : "border-line-strong"}`}
                style={{ left: joint }}
              />
            )}
            <span
              aria-hidden
              className={`pointer-events-none absolute top-0 h-4 rounded-bl-[6px] border-b border-l ${lit.elbow ? "border-accent" : "border-line-strong"}`}
              style={{
                left: joint,
                width: INDENT - CHEVRON / 2 + (children.length ? 2 : CHEVRON + 2),
              }}
            />
          </>
        )}
        {shown && (
          // biome-ignore lint/a11y/useSemanticElements: the ARIA tree pattern nests items in role="group"
          <div role="group">
            {children.map((c, i) =>
              render(c, depth + 1, i === children.length - 1, {
                elbow: i === litAt,
                trunk: i < litAt,
              }),
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <nav aria-label="Outline" className="flex h-full min-h-0 flex-col">
      <div
        className={
          panel
            ? "sr-only"
            : "flex h-control-lg shrink-0 items-center border-b border-line pr-1 pl-gutter"
        }
      >
        <h2 className="eyebrow flex-1" id="outline-label">
          Outline
        </h2>
        <IconButton
          icon={PanelLeftClose}
          hidden={panel}
          label="Hide outline"
          shortcut="O"
          tabIndex={visible ? 0 : -1}
          onClick={() => map.getState().setOutline(false)}
        />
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

"use client";

import { type LucideIcon, X } from "lucide-react";
import { Fragment, type KeyboardEvent, useRef } from "react";
import { useTooltip } from "./Tooltip";

export interface TabItem {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Tabs that cannot close, such as the library, are pinned: a fixed tab showing only the icon. */
  closable?: boolean;
}

export interface TabBarProps {
  label: string;
  tabs: TabItem[];
  active: string;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
}

function Tab({
  tab,
  on,
  onSelect,
  onClose,
  onKeyDown,
}: {
  tab: TabItem;
  on: boolean;
  onSelect: () => void;
  onClose: () => void;
  onKeyDown: (e: KeyboardEvent) => void;
}) {
  const { anchor, node } = useTooltip(tab.label);
  const Icon = tab.icon;
  const pinned = !tab.closable;
  return (
    <div
      data-presence="open"
      data-on={on || undefined}
      className={`group relative flex h-control min-w-0 items-center rounded-sm ${
        pinned ? "shrink-0" : "max-w-52 min-w-20 flex-1 basis-52"
      } ${
        on
          ? "bg-selected text-ink shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-accent)_45%,transparent)]"
          : "text-body hover:bg-hover hover:text-ink"
      }`}
    >
      <button
        type="button"
        role="tab"
        aria-selected={on}
        aria-label={pinned ? tab.label : undefined}
        aria-keyshortcuts={tab.closable ? "Delete" : undefined}
        tabIndex={on ? 0 : -1}
        onClick={onSelect}
        onAuxClick={(e) => e.button === 1 && tab.closable && onClose()}
        {...anchor}
        onKeyDown={(e) => {
          anchor.onKeyDown(e);
          onKeyDown(e);
        }}
        className={`${anchor.className} flex h-full min-w-0 flex-1 items-center gap-2 text-ui ${
          pinned ? "justify-center px-2.5" : "pr-1 pl-2.5"
        }`}
      >
        <Icon
          className={`size-4 shrink-0 ${on ? "text-accent" : "text-icon"}`}
          strokeWidth={1.75}
          aria-hidden
        />
        {!pinned && <span className="truncate">{tab.label}</span>}
      </button>
      {node}
      {/* Pointer only: a tablist may hold only tabs, and Delete closes the tab from the keyboard. */}
      {tab.closable && (
        <span
          aria-hidden
          data-close
          className={`mr-1 inline-flex size-control-sm shrink-0 cursor-default items-center justify-center rounded-xs text-icon hover:bg-pressed hover:text-ink ${
            on ? "" : "opacity-0 group-hover:opacity-100"
          }`}
          onClick={onClose}
        >
          <X className="size-3.5" strokeWidth={1.75} />
        </span>
      )}
    </div>
  );
}

/** Open things as tabs, like Zotero's: a pinned library, then shrinking tabs; arrows move, Delete or a middle click closes. */
export function TabBar({ label, tabs, active, onSelect, onClose }: TabBarProps) {
  const root = useRef<HTMLDivElement>(null);
  const keys = (e: KeyboardEvent, index: number) => {
    const tab = tabs[index];
    if (e.key === "Delete" && tab?.closable) {
      e.preventDefault();
      onClose(tab.id);
      return;
    }
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = tabs[(index + step + tabs.length) % tabs.length];
    if (!next) return;
    onSelect(next.id);
    root.current?.querySelectorAll<HTMLElement>("[role=tab]")[tabs.indexOf(next)]?.focus();
  };
  const at = tabs.findIndex((t) => t.id === active);
  return (
    <div
      ref={root}
      role="tablist"
      aria-label={label}
      className="flex h-full min-w-0 flex-1 items-center px-1.5"
    >
      {tabs.map((t, i) => (
        <Fragment key={t.id}>
          {i > 0 && (
            // Dividers sit between tabs at rest; the open tab needs none beside it.
            <span
              aria-hidden
              className={`mx-0.5 h-4 w-px shrink-0 ${i === at || i - 1 === at ? "bg-transparent" : "bg-line"}`}
            />
          )}
          <Tab
            tab={t}
            on={t.id === active}
            onSelect={() => onSelect(t.id)}
            onClose={() => onClose(t.id)}
            onKeyDown={(e) => keys(e, i)}
          />
        </Fragment>
      ))}
    </div>
  );
}

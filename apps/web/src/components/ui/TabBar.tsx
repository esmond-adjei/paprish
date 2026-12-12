"use client";

import { type LucideIcon, X } from "lucide-react";
import { type KeyboardEvent, useRef } from "react";
import { useTooltip } from "./Tooltip";

export interface TabItem {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Pinned tabs, such as the library, cannot close. */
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
  return (
    <div
      data-presence="open"
      className={`group relative flex h-full max-w-60 min-w-0 shrink items-center ${
        on ? "bg-page text-ink" : "text-body hover:bg-hover hover:text-ink"
      }`}
    >
      <button
        type="button"
        role="tab"
        aria-selected={on}
        aria-keyshortcuts={tab.closable ? "Delete" : undefined}
        tabIndex={on ? 0 : -1}
        onClick={onSelect}
        onAuxClick={(e) => e.button === 1 && tab.closable && onClose()}
        {...anchor}
        onKeyDown={(e) => {
          anchor.onKeyDown(e);
          onKeyDown(e);
        }}
        className={`${anchor.className} flex h-full min-w-0 flex-1 items-center gap-2 pl-3 text-ui ${tab.closable ? "pr-1" : "pr-3"}`}
      >
        <Icon className="size-4 shrink-0 text-icon" strokeWidth={1.75} aria-hidden />
        <span className="truncate">{tab.label}</span>
      </button>
      {node}
      {/* Pointer only: a tablist may hold only tabs, and Delete closes the tab from the keyboard. */}
      {tab.closable && (
        <span
          aria-hidden
          data-close
          className={`mr-1 inline-flex size-control-sm shrink-0 cursor-default items-center justify-center text-icon hover:bg-pressed hover:text-ink ${
            on ? "" : "opacity-0 group-hover:opacity-100"
          }`}
          onClick={onClose}
        >
          <X className="size-3.5" strokeWidth={1.75} />
        </span>
      )}
      {on && <span aria-hidden className="absolute inset-x-0 top-0 h-0.5 bg-accent" />}
    </div>
  );
}

/** Open things as tabs, like Zotero's reader: arrows move, Delete or a middle click closes. */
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
  return (
    <div ref={root} role="tablist" aria-label={label} className="flex h-full min-w-0 items-stretch">
      {tabs.map((t, i) => (
        <Tab
          key={t.id}
          tab={t}
          on={t.id === active}
          onSelect={() => onSelect(t.id)}
          onClose={() => onClose(t.id)}
          onKeyDown={(e) => keys(e, i)}
        />
      ))}
    </div>
  );
}

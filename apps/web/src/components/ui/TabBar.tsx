"use client";

import { type LucideIcon, Volume2, X } from "lucide-react";
import { Fragment, type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTooltip } from "./Tooltip";

export interface TabItem {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Overrides the icon's usual colour. */
  color?: string;
  /** Tabs that cannot close, such as the library, are pinned: a fixed tab showing only the icon. */
  closable?: boolean;
  /** Being read aloud: a speaker shows beside the name. */
  playing?: boolean;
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
      data-tab={tab.id}
      data-on={on || undefined}
      className={`group relative flex h-control min-w-0 items-center rounded-sm ${
        pinned
          ? "shrink-0"
          : `@container/tab max-w-52 flex-1 basis-52 ${on ? "min-w-24 max-sm:min-w-16" : "min-w-9"}`
      } ${on ? "text-ink" : "text-body hover:bg-hover hover:text-ink"}`}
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
          className={`size-4 shrink-0 ${on ? "text-ink" : "text-icon"} ${tab.playing ? "@max-[5rem]/tab:hidden" : ""}`}
          style={{ color: tab.color }}
          strokeWidth={1.75}
          aria-hidden
        />
        {!pinned && (
          <span className="fade-end min-w-0 flex-1 @max-[5rem]/tab:sr-only">{tab.label}</span>
        )}
        {tab.playing && (
          <>
            <Volume2 className="size-3.5 shrink-0 text-ink" strokeWidth={1.75} aria-hidden />
            <span className="sr-only">, reading aloud</span>
          </>
        )}
      </button>
      {node}
      {/* Pointer only: a tablist may hold only tabs, and Delete closes the tab from the keyboard. */}
      {tab.closable && (
        <span
          aria-hidden
          data-close
          className={`mr-1 inline-flex size-control-sm shrink-0 cursor-default items-center justify-center rounded-xs text-icon hover:bg-pressed hover:text-ink @max-[5rem]/tab:hidden ${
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

interface Thumb {
  x: number;
  y: number;
  w: number;
  h: number;
  glide: boolean;
}

/** Open things as tabs, like Zotero's: optional pinned tabs, then ones that shrink to their icon; arrows move, Delete or a middle click closes. */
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
    select(next.id);
    root.current?.querySelectorAll<HTMLElement>("[role=tab]")[tabs.indexOf(next)]?.focus();
  };
  const at = tabs.findIndex((t) => t.id === active);

  // One highlight glides between tabs; it appears in place when there was none, as after the library.
  const [thumb, setThumb] = useState<Thumb | null>(null);
  const shown = useRef(false);
  // The highlight sets off on the click, before the page behind the tab has loaded.
  const [aim, setAim] = useState<string | null>(null);
  const target = aim ?? active;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new active tab ends the wait
  useLayoutEffect(() => setAim(null), [active]);
  const select = (id: string) => {
    if (id !== active) setAim(id);
    onSelect(id);
  };
  // With too many tabs for the room, the row scrolls and the open one stays in view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a tab opened or chosen moves the row
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const watch = new ResizeObserver(() =>
      el
        .querySelector('[aria-selected="true"]')
        ?.parentElement?.scrollIntoView({ block: "nearest", inline: "nearest" }),
    );
    watch.observe(el);
    return () => watch.disconnect();
  }, [active, tabs.length]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: measure again whenever the tabs or the open one change
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const place = () => {
      const tab = [...el.querySelectorAll<HTMLElement>("[data-tab]")].find(
        (t) => t.dataset.tab === target,
      );
      if (!tab) {
        shown.current = false;
        setThumb(null);
        return;
      }
      const next = {
        x: tab.offsetLeft,
        y: tab.offsetTop,
        w: tab.offsetWidth,
        h: tab.offsetHeight,
        glide: shown.current,
      };
      shown.current = true;
      setThumb((t) =>
        t && t.x === next.x && t.y === next.y && t.w === next.w && t.glide === next.glide
          ? t
          : next,
      );
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(el);
    for (const child of el.children) watch.observe(child);
    return () => watch.disconnect();
  }, [target, tabs]);

  return (
    <div
      ref={root}
      role="tablist"
      aria-label={label}
      className="no-scrollbar relative flex h-full min-w-0 flex-1 items-center overflow-x-auto overflow-y-hidden px-1.5"
    >
      {thumb && (
        <span
          aria-hidden
          className={`pointer-events-none absolute top-0 left-0 rounded-sm bg-active ease-(--ease) starting:opacity-0 motion-reduce:transition-none ${
            thumb.glide
              ? "transition-[opacity,translate,width] duration-200"
              : "transition-opacity duration-150"
          }`}
          style={{ translate: `${thumb.x}px ${thumb.y}px`, width: thumb.w, height: thumb.h }}
        />
      )}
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
            onSelect={() => select(t.id)}
            onClose={() => onClose(t.id)}
            onKeyDown={(e) => keys(e, i)}
          />
        </Fragment>
      ))}
    </div>
  );
}

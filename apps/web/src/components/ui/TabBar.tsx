"use client";

import { type LucideIcon, Volume2, X } from "lucide-react";
import {
  Fragment,
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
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
  /** Moves a tab to a new place in the row; without it tabs stay where they are. */
  onMove?: (id: string, to: number) => void;
}

// Tabs belong to the page, never to a desktop window's title bar.
const NO_WINDOW = "[-webkit-app-region:no-drag]";
const menuItem =
  "flex min-h-control w-full items-center rounded-sm px-2.5 text-left text-ui text-ink hover:bg-hover focus-visible:bg-hover";

function Tab({
  tab,
  on,
  onSelect,
  onClose,
  onKeyDown,
  onGrab,
  onMenu,
}: {
  tab: TabItem;
  on: boolean;
  onSelect: () => void;
  onClose: () => void;
  onKeyDown: (e: KeyboardEvent) => void;
  onGrab: (e: PointerEvent<HTMLDivElement>) => void;
  onMenu: (x: number, y: number) => void;
}) {
  const { anchor, node } = useTooltip(tab.label);
  const Icon = tab.icon;
  const pinned = !tab.closable;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the tab inside takes the keys; this only reorders under the pointer
    <div
      data-presence="open"
      data-tab={tab.id}
      data-on={on || undefined}
      onPointerDown={onGrab}
      onContextMenu={(e) => {
        e.preventDefault();
        const box = e.currentTarget.getBoundingClientRect();
        onMenu(e.clientX || box.left, e.clientY || box.bottom);
      }}
      className={`${NO_WINDOW} group relative flex h-control min-w-0 items-center rounded-sm ${
        pinned
          ? "shrink-0"
          : `@container/tab max-w-52 flex-1 basis-52 ${on ? "min-w-24 max-sm:min-w-16" : "min-w-9"}`
      } ${on ? "text-ink" : "text-body hover:bg-hover hover:text-ink"} transition-[translate] duration-200 ease-(--ease) motion-reduce:transition-none data-grabbed:z-10 data-grabbed:bg-active data-grabbed:text-ink data-grabbed:shadow-overlay data-grabbed:transition-none`}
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
          className={`mr-1 inline-flex size-control-sm shrink-0 cursor-default items-center justify-center rounded-xs text-icon hover:bg-pressed hover:text-ink ${
            on ? "" : "@max-[5rem]/tab:hidden"
          }`}
          onPointerDown={(e) => e.stopPropagation()}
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
export function TabBar({ label, tabs, active, onSelect, onClose, onMove }: TabBarProps) {
  const root = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  // A drag that moved a tab ends without the click that would open it.
  const dragged = useRef(false);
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
    if (e.ctrlKey && e.shiftKey && tab?.closable && onMove) {
      const to = index + step;
      if (tabs[to]?.closable) onMove(tab.id, to);
      return;
    }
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
    setAim(id === active ? null : id);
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

  // The grabbed tab follows the pointer and the others make room; the order changes on release.
  const grab = (id: string) => (e: PointerEvent<HTMLDivElement>) => {
    const tab = tabs.find((t) => t.id === id);
    const bar = root.current;
    if (e.button !== 0 || !onMove || !tab?.closable || !bar) return;
    const el = e.currentTarget;
    const start = e.clientX;
    const row = [...bar.querySelectorAll<HTMLElement>("[data-tab]")];
    const boxes = row.map((t) => t.getBoundingClientRect());
    const from = row.indexOf(el);
    const lo = tabs.findIndex((t) => t.closable);
    const hi = tabs.findLastIndex((t) => t.closable);
    const own = boxes[from];
    const first = boxes[lo];
    const last = boxes[hi];
    if (!own || !first || !last) return;
    const gap = boxes.length > 1 ? (boxes[1]?.left ?? 0) - (boxes[0]?.right ?? 0) : 0;
    const room = own.width + gap;
    const middle = (i: number) => {
      const b = boxes[i];
      return b ? b.left + b.width / 2 : 0;
    };
    let to = from;
    dragged.current = false;
    const move = (m: globalThis.PointerEvent) => {
      if (!dragged.current && Math.abs(m.clientX - start) < 5) return;
      if (!dragged.current) {
        dragged.current = true;
        el.setPointerCapture(m.pointerId);
        el.dataset.grabbed = "";
        bar.dataset.dragging = "";
      }
      const dx = Math.min(
        Math.max(m.clientX - start, first.left - own.left),
        last.right - own.right,
      );
      el.style.translate = `${dx}px 0`;
      // A neighbour gives way once the grabbed tab covers half of it.
      to = from;
      while (to < hi && own.right + dx > middle(to + 1)) to++;
      while (to > lo && own.left + dx < middle(to - 1)) to--;
      row.forEach((t, i) => {
        if (t === el) return;
        const shift = i > from && i <= to ? -room : i < from && i >= to ? room : 0;
        t.style.translate = shift ? `${shift}px 0` : "";
      });
    };
    const end = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
      setTimeout(() => {
        dragged.current = false;
      });
      if (!dragged.current) return;
      const left = el.getBoundingClientRect().left;
      for (const t of row) {
        t.style.transition = "none";
        t.style.translate = "";
      }
      delete el.dataset.grabbed;
      delete bar.dataset.dragging;
      shown.current = false;
      if (to !== from) flushSync(() => onMove(id, to));
      // The dropped tab glides from where it was let go into its place.
      el.style.translate = `${left - el.getBoundingClientRect().left}px 0`;
      requestAnimationFrame(() => {
        for (const t of row) t.style.transition = "";
        el.style.translate = "";
      });
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  };

  return (
    <>
      <div
        ref={root}
        role="tablist"
        aria-label={label}
        className="group/tabs no-scrollbar relative flex h-full min-w-0 flex-1 items-center overflow-x-auto overflow-y-hidden px-1.5"
      >
        {thumb && (
          <span
            aria-hidden
            className={`pointer-events-none absolute top-0 left-0 rounded-sm bg-active ease-(--ease) group-data-dragging/tabs:opacity-0 starting:opacity-0 motion-reduce:transition-none ${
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
                className={`${NO_WINDOW} mx-0.5 h-4 w-px shrink-0 group-data-dragging/tabs:invisible ${i === at || i - 1 === at ? "bg-transparent" : "bg-line"}`}
              />
            )}
            <Tab
              tab={t}
              on={t.id === active}
              onSelect={() => {
                if (dragged.current) dragged.current = false;
                else select(t.id);
              }}
              onClose={() => onClose(t.id)}
              onKeyDown={(e) => keys(e, i)}
              onGrab={grab(t.id)}
              onMenu={(x, y) => setMenu({ id: t.id, x, y })}
            />
          </Fragment>
        ))}
      </div>
      {menu && (
        <TabMenu
          at={menu}
          onClose={() => setMenu(null)}
          actions={tabMenu(tabs, menu.id, active, onClose, select)}
        />
      )}
    </>
  );
}

type Action = { label: string; run: () => void };

function tabMenu(
  tabs: TabItem[],
  id: string,
  active: string,
  close: (id: string) => void,
  select: (id: string) => void,
): Action[] {
  const at = tabs.findIndex((t) => t.id === id);
  const tab = tabs[at];
  if (!tab) return [];
  const closeAll = (gone: TabItem[]) => {
    for (const t of gone) close(t.id);
    // Last, so it wins over where closing the open tab would go.
    if (gone.some((t) => t.id === active)) select(id);
  };
  const others = tabs.filter((t) => t.closable && t.id !== id);
  const right = tabs.slice(at + 1).filter((t) => t.closable);
  return [
    ...(tab.closable ? [{ label: "Close tab", run: () => close(id) }] : []),
    ...(others.length ? [{ label: "Close other tabs", run: () => closeAll(others) }] : []),
    ...(right.length ? [{ label: "Close tabs to the right", run: () => closeAll(right) }] : []),
  ];
}

/** The tab's own menu on a right click, in place of the window's. */
function TabMenu({
  at,
  actions,
  onClose,
}: {
  at: { x: number; y: number };
  actions: Action[];
  onClose: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState(at);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    el.showPopover();
    const box = el.getBoundingClientRect();
    setPlace({
      x: Math.max(4, Math.min(at.x, innerWidth - box.width - 4)),
      y: Math.max(4, Math.min(at.y, innerHeight - box.height - 4)),
    });
    el.querySelector("button")?.focus();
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
  if (!actions.length) return null;
  return (
    <div
      ref={root}
      popover="manual"
      role="menu"
      aria-label="Tab"
      className={`${NO_WINDOW} fixed m-0 w-56 rounded-md border border-line-strong bg-surface p-1 shadow-overlay`}
      style={{ left: place.x, top: place.y }}
    >
      {actions.map((a) => (
        <button
          key={a.label}
          type="button"
          role="menuitem"
          className={menuItem}
          onClick={() => {
            onClose();
            a.run();
          }}
        >
          {a.label}
        </button>
      ))}
    </div>
  );
}

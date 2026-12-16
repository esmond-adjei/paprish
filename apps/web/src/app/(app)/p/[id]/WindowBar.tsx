"use client";

import type { DockviewApi } from "dockview-react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Columns2,
  type LucideIcon,
  PanelsTopLeft,
  RotateCcw,
} from "lucide-react";
import { type ComponentProps, useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { IconButton } from "@/components/ui/IconButton";
import { usePresence } from "@/components/ui/Presence";
import { useTooltip } from "@/components/ui/Tooltip";
import {
  carry,
  type Edge,
  fill,
  isSplit,
  ORDER,
  PANEL_ICON,
  PANEL_TITLE,
  type PanelId,
  place,
  split,
} from "./Dock";

const SAVED = "paprish.windows";
const FIRST: PanelId[] = ["pdf", "map", "chat", "notes", "cards"];
const EDGES: { edge: Edge; Icon: LucideIcon }[] = [
  { edge: "left", Icon: ArrowLeft },
  { edge: "right", Icon: ArrowRight },
  { edge: "top", Icon: ArrowUp },
  { edge: "bottom", Icon: ArrowDown },
];

/** The windows with a button in the bar, the same for every paper. */
const useListed = create<{ listed: PanelId[]; list: (id: PanelId, on: boolean) => void }>(
  (set, get) => {
    let listed = FIRST;
    try {
      const saved = JSON.parse(localStorage.getItem(SAVED) ?? "null");
      if (Array.isArray(saved)) listed = ORDER.filter((id) => saved.includes(id));
    } catch {}
    return {
      listed,
      list: (id, on) => {
        const next = ORDER.filter((x) => (x === id ? on : get().listed.includes(x)));
        localStorage.setItem(SAVED, JSON.stringify(next));
        set({ listed: next });
      },
    };
  },
);

function WindowButton({
  icon: Icon,
  name,
  hint,
  on,
  ...rest
}: { icon: LucideIcon; name: string; hint: string; on: boolean } & ComponentProps<"button">) {
  const { anchor, node } = useTooltip(`${name}: ${hint}`);
  return (
    <>
      <button
        type="button"
        aria-label={name}
        aria-pressed={on}
        {...anchor}
        {...rest}
        className={`${anchor.className} inline-grid h-control-sm w-8 shrink-0 max-sm:w-6 place-items-center text-body select-none hover:bg-hover hover:text-ink aria-pressed:bg-active aria-pressed:text-ink aria-pressed:shadow-[0_1px_2px_rgb(0_0_0/0.25)]`}
      >
        <Icon className="size-4" strokeWidth={1.75} aria-hidden />
      </button>
      {node}
    </>
  );
}

/** Every window of a paper: click to fill the page with one, drag to place it beside others. */
export function WindowBar({
  api,
  present,
}: {
  api: DockviewApi | null;
  present: ReadonlySet<PanelId>;
}) {
  const { listed, list } = useListed();
  // A window opened some other way gets its button too.
  useEffect(() => {
    for (const id of present) if (!useListed.getState().listed.includes(id)) list(id, true);
  }, [present, list]);
  const both = isSplit(present);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be a flex row in every browser
    <div
      role="group"
      aria-label="Windows"
      className="mr-2 flex items-center gap-0.5 rounded-sm border border-line bg-page p-0.5 [&_button]:rounded-xs"
    >
      <WindowButton
        icon={Columns2}
        name="Split"
        hint="the PDF and the map side by side"
        on={both}
        onClick={() => api && split(api)}
      />
      {listed.map((id) => (
        <WindowButton
          key={id}
          icon={PANEL_ICON[id]}
          name={PANEL_TITLE[id]}
          hint="click to fill the page, drag to place"
          on={!both && present.has(id)}
          onClick={() => api && fill(api, id)}
          {...carry(id)}
        />
      ))}
      <span aria-hidden className="mx-0.5 h-4 w-px bg-line" />
      <WindowsMenu api={api} present={present} listed={listed} onList={list} />
    </div>
  );
}

/** Chooses the bar's windows, and places them from the keyboard where the bar's buttons are dragged. */
function WindowsMenu({
  api,
  present,
  listed,
  onList,
}: {
  api: DockviewApi | null;
  present: ReadonlySet<PanelId>;
  listed: PanelId[];
  onList: (id: PanelId, on: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const { mounted, state } = usePresence(open);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const toggle = (id: PanelId, on: boolean) => {
    const panel = api?.getPanel(id);
    if (!on && panel) api?.removePanel(panel);
    onList(id, on);
  };

  return (
    <div ref={root} className="relative">
      <IconButton
        icon={PanelsTopLeft}
        label="Choose windows"
        size="tab"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      />
      {mounted && (
        <div
          data-presence={state}
          className="absolute top-full right-0 z-50 mt-1 w-72 rounded-md border border-line-strong bg-surface py-1 text-ui shadow-overlay"
          data-testid="windows-menu"
        >
          {ORDER.map((id) => {
            const Icon = PANEL_ICON[id];
            const name = PANEL_TITLE[id];
            const alone = present.has(id) && present.size === 1;
            return (
              <div key={id} className="group flex h-control items-center gap-0.5 pr-1 pl-3">
                <label className="flex flex-1 cursor-pointer items-center gap-2.5 text-ink">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={listed.includes(id)}
                    onChange={(e) => toggle(id, e.target.checked)}
                  />
                  <Icon className="size-4" strokeWidth={1.75} aria-hidden />
                  {name}
                </label>
                {listed.includes(id) &&
                  !alone &&
                  EDGES.map(({ edge, Icon }) => (
                    <IconButton
                      key={edge}
                      icon={Icon}
                      size="sm"
                      label={
                        present.has(id)
                          ? `Move ${name} to the ${edge}`
                          : `Open ${name} on the ${edge}`
                      }
                      className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
                      onClick={() => api && place(api, id, edge)}
                    />
                  ))}
              </div>
            );
          })}
          <button
            type="button"
            className="mt-1 flex h-control w-full items-center gap-2.5 border-t border-line px-3 text-left text-ink hover:bg-hover"
            onClick={() => {
              if (api) {
                api.clear();
                split(api);
              }
              setOpen(false);
            }}
          >
            <RotateCcw className="size-4 text-icon" strokeWidth={1.75} aria-hidden />
            Reset layout
          </button>
        </div>
      )}
    </div>
  );
}

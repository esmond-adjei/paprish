"use client";

import {
  type DockviewApi,
  DockviewReact,
  type DockviewReadyEvent,
  type DockviewTheme,
  type IDockviewHeaderActionsProps,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
} from "dockview-react";
import "dockview-react/dist/styles/dockview.css";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  PanelsTopLeft,
  RotateCcw,
  X,
} from "lucide-react";
import { type FunctionComponent, useCallback, useEffect, useRef, useState } from "react";
import { createSlots, SlotsContext, useSetHeaderSlot } from "@/components/PanelHeader";
import { IconButton } from "@/components/ui/IconButton";
import { usePresence } from "@/components/ui/Presence";

export type PanelId = "map" | "pdf" | "details" | "outline" | "chat" | "cards";
export type Preset = "map" | "split" | "read";

export const PANEL_TITLE: Record<PanelId, string> = {
  map: "Map",
  pdf: "PDF",
  details: "Topic details",
  outline: "Outline",
  chat: "Ask",
  cards: "Cards",
};
const ORDER: PanelId[] = ["map", "pdf", "details", "outline", "chat", "cards"];
const WIDTH: Partial<Record<PanelId, number>> = {
  chat: 400,
  cards: 380,
  details: 380,
  outline: 280,
};
const SAVED = "paprish.dock.v1";
const OLD_PRESET = "paprish.layout";

const theme: DockviewTheme = { name: "paprish", className: "dockview-theme-paprish", gap: 0 };

// No close button inside the title: a button in a tab is a control inside a control. It sits at the row's end.
/** The window's name, which is also its drag handle. */
function Title({ api }: IDockviewPanelHeaderProps) {
  return <span className="dock-title">{api.title}</span>;
}

/** The rest of a window's title row, where the panel showing in it draws its own header. */
function Slot({ activePanel }: IDockviewHeaderActionsProps) {
  const id = activePanel?.id;
  const setHeaderSlot = useSetHeaderSlot();
  const ref = useCallback(
    (el: HTMLDivElement | null) => {
      if (!id) return;
      setHeaderSlot(id, el);
      return () => setHeaderSlot(id, null);
    },
    [id, setHeaderSlot],
  );
  return <div ref={ref} className="@container flex h-full min-w-0 flex-1 overflow-hidden" />;
}

/** Closes the window's showing panel; round on a soft fill so it reads as the window's, not the panel's. */
function Close({ activePanel, containerApi }: IDockviewHeaderActionsProps) {
  if (!activePanel) return null;
  return (
    <div className="flex h-full items-center pr-2 pl-1">
      <IconButton
        icon={X}
        size="sm"
        label={`Close ${activePanel.title ?? "window"}`}
        className="size-5! rounded-full! bg-hover hover:bg-pressed"
        onClick={() => containerApi.removePanel(activePanel)}
      />
    </div>
  );
}

type Edge = "left" | "right" | "top" | "bottom";
const EDGES: { edge: Edge; label: string; Icon: typeof ArrowLeft }[] = [
  { edge: "left", label: "left", Icon: ArrowLeft },
  { edge: "right", label: "right", Icon: ArrowRight },
  { edge: "top", label: "top", Icon: ArrowUp },
  { edge: "bottom", label: "bottom", Icon: ArrowDown },
];
const DIRECTION = { left: "left", right: "right", top: "above", bottom: "below" } as const;

export function presetOf(present: ReadonlySet<PanelId>): Preset | null {
  const map = present.has("map");
  const pdf = present.has("pdf");
  if (present.size === 1 && map) return "map";
  if (present.size === 1 && pdf) return "read";
  if (present.size === 2 && map && pdf) return "split";
  return null;
}

function add(api: DockviewApi, id: PanelId, where?: { edge?: Edge; beside?: PanelId }) {
  if (api.getPanel(id)) return;
  const reference = where?.beside && api.getPanel(where.beside);
  api.addPanel({
    id,
    component: id,
    title: PANEL_TITLE[id],
    renderer: "always",
    ...(reference
      ? { position: { referencePanel: reference, direction: DIRECTION[where?.edge ?? "right"] } }
      : where?.edge && api.panels.length
        ? { position: { direction: DIRECTION[where.edge] } }
        : {}),
  });
}

/** Brings a panel forward, opening it at its usual side when it is closed. */
export function reveal(api: DockviewApi, id: PanelId) {
  const panel = api.getPanel(id);
  if (panel) {
    panel.api.setActive();
    return;
  }
  openAt(api, id, id === "map" || id === "outline" ? "left" : "right");
}

/** Closes a panel in view, brings forward one hidden behind another tab, opens one that is closed. */
export function toggle(api: DockviewApi, id: PanelId) {
  const panel = api.getPanel(id);
  if (panel?.api.isVisible) api.removePanel(panel);
  else reveal(api, id);
}

function openAt(api: DockviewApi, id: PanelId, edge: Edge) {
  add(api, id, { edge });
  const width = WIDTH[id];
  if (width && api.panels.length > 1) api.getPanel(id)?.api.setSize({ width });
}

/** Keeps panels that are already open, so the map and the PDF are not reloaded. */
export function applyPreset(api: DockviewApi, preset: Preset) {
  const want: PanelId[] = preset === "map" ? ["map"] : preset === "read" ? ["pdf"] : ["map", "pdf"];
  for (const panel of [...api.panels])
    if (!want.includes(panel.id as PanelId)) api.removePanel(panel);
  if (want.includes("map")) add(api, "map", { edge: "left", beside: "pdf" });
  if (want.includes("pdf")) add(api, "pdf", { edge: "right", beside: "map" });
  if (preset === "split") {
    const map = api.getPanel("map");
    map?.api.setSize({ width: Math.round(api.width / 2) });
  }
}

export interface DockProps {
  components: Record<PanelId, FunctionComponent<IDockviewPanelProps>>;
  /** Called with the dock's api once, and with the open panels on every change. */
  onReady: (api: DockviewApi) => void;
  onPanels: (present: ReadonlySet<PanelId>) => void;
}

/** The paper page's panels: drag a title to any edge or onto another title, drag a divider to resize; remembered. */
export function Dock({ components, onReady, onPanels }: DockProps) {
  const [slots] = useState(createSlots);
  const ready = (e: DockviewReadyEvent) => {
    const { api } = e;
    let restored = false;
    try {
      const saved = localStorage.getItem(SAVED);
      if (saved) {
        api.fromJSON(JSON.parse(saved));
        restored = api.panels.length > 0;
      }
    } catch {
      api.clear();
    }
    if (!restored) {
      const old = localStorage.getItem(OLD_PRESET);
      applyPreset(api, old === "map" || old === "read" ? old : "split");
    }
    const report = () => {
      // Layouts saved while lone panels hid their titles bring that back; every title is a drag handle now.
      for (const group of api.groups) group.header.hidden = false;
      onPanels(new Set(api.panels.map((p) => p.id as PanelId)));
    };
    api.onDidLayoutChange(() => {
      localStorage.setItem(SAVED, JSON.stringify(api.toJSON()));
      report();
    });
    report();
    onReady(api);
  };
  return (
    <SlotsContext value={slots}>
      <DockviewReact
        className="size-full"
        components={components}
        onReady={ready}
        theme={theme}
        defaultRenderer="always"
        defaultTabComponent={Title}
        leftHeaderActionsComponent={Slot}
        rightHeaderActionsComponent={Close}
        disableFloatingGroups
      />
    </SlotsContext>
  );
}

/** Every move the dock allows by dragging, also from a menu that works with the keyboard. */
export function PanelsMenu({
  api,
  present,
  available,
  size = "md",
}: {
  api: DockviewApi | null;
  present: ReadonlySet<PanelId>;
  available: ReadonlySet<PanelId>;
  size?: "sm" | "md";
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

  const toggle = (id: PanelId) => {
    if (!api) return;
    const panel = api.getPanel(id);
    if (panel) api.removePanel(panel);
    else openAt(api, id, id === "outline" ? "left" : "right");
  };
  const move = (id: PanelId, edge: Edge) => {
    const panel = api?.getPanel(id);
    if (!api || !panel) return;
    if (api.panels.length === 1) return;
    api.removePanel(panel);
    add(api, id, { edge });
  };

  return (
    <div ref={root} className="relative">
      <IconButton
        icon={PanelsTopLeft}
        label="Panels"
        size={size}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      />
      {mounted && (
        <div
          data-presence={state}
          className="absolute top-full right-0 z-50 mt-1 w-72 rounded-md border border-line-strong bg-surface py-1 text-ui shadow-overlay"
          data-testid="panels-menu"
        >
          {ORDER.filter((id) => available.has(id)).map((id) => (
            <div key={id} className="flex h-control items-center gap-0.5 pr-1 pl-3">
              <label className="flex flex-1 cursor-pointer items-center gap-2.5 text-ink">
                <input
                  type="checkbox"
                  className="size-4 accent-(--accent)"
                  checked={present.has(id)}
                  onChange={() => toggle(id)}
                />
                {PANEL_TITLE[id]}
              </label>
              {present.has(id) &&
                present.size > 1 &&
                EDGES.map(({ edge, label, Icon }) => (
                  <IconButton
                    key={edge}
                    icon={Icon}
                    size="sm"
                    label={`Move ${PANEL_TITLE[id]} to the ${label}`}
                    onClick={() => move(id, edge)}
                  />
                ))}
            </div>
          ))}
          <button
            type="button"
            className="mt-1 flex h-control w-full items-center gap-2.5 border-t border-line px-3 text-left text-ink hover:bg-hover"
            onClick={() => {
              if (api) {
                api.clear();
                applyPreset(api, "split");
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

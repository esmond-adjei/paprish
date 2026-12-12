"use client";

import {
  type DockviewApi,
  DockviewReact,
  type DockviewReadyEvent,
  type DockviewTheme,
  type IDockviewPanelProps,
} from "dockview-react";
import "dockview-react/dist/styles/dockview.css";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, PanelsTopLeft } from "lucide-react";
import { type FunctionComponent, type ReactNode, useEffect, useRef, useState } from "react";
import { iconButton } from "@/ui/TopBar";

export type PanelId = "map" | "pdf" | "details" | "outline" | "chat";
export type Preset = "map" | "split" | "read";

export const PANEL_TITLE: Record<PanelId, string> = {
  map: "Map",
  pdf: "PDF",
  details: "Topic details",
  outline: "Outline",
  chat: "Ask",
};
const ORDER: PanelId[] = ["map", "pdf", "details", "outline", "chat"];
const WIDTH: Partial<Record<PanelId, number>> = { chat: 400, details: 380, outline: 280 };
const SAVED = "paprish.dock.v1";
const OLD_PRESET = "paprish.layout";

const theme: DockviewTheme = { name: "paprish", className: "dockview-theme-paprish", gap: 0 };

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

/** The paper page's panels: drag a tab to split or join, drag a divider to resize; remembered for every paper. */
export function Dock({ components, onReady, onPanels }: DockProps) {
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
    const report = () => onPanels(new Set(api.panels.map((p) => p.id as PanelId)));
    api.onDidLayoutChange(() => {
      localStorage.setItem(SAVED, JSON.stringify(api.toJSON()));
      report();
    });
    report();
    onReady(api);
  };
  return (
    <DockviewReact
      className="size-full"
      components={components}
      onReady={ready}
      theme={theme}
      defaultRenderer="always"
      disableFloatingGroups
    />
  );
}

/** Every move the dock allows by dragging, also from a menu that works with the keyboard. */
export function PanelsMenu({
  api,
  present,
  available,
}: {
  api: DockviewApi | null;
  present: ReadonlySet<PanelId>;
  available: ReadonlySet<PanelId>;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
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
      <button
        type="button"
        className={iconButton}
        aria-label="Panels"
        title="Panels"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <PanelsTopLeft className="size-[18px]" strokeWidth={1.75} />
      </button>
      {open && (
        <div
          className="absolute top-full right-0 z-50 mt-1 w-80 border border-line-strong bg-surface py-1 text-[14px]"
          data-testid="panels-menu"
        >
          {ORDER.filter((id) => available.has(id)).map((id) => (
            <div key={id} className="flex items-center gap-2 px-3 py-1.5">
              <label className="flex flex-1 cursor-pointer items-center gap-2.5 text-ink">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--accent)]"
                  checked={present.has(id)}
                  onChange={() => toggle(id)}
                />
                {PANEL_TITLE[id]}
              </label>
              {present.has(id) &&
                present.size > 1 &&
                EDGES.map(({ edge, label, Icon }) => (
                  <button
                    key={edge}
                    type="button"
                    className="inline-flex size-7 items-center justify-center text-icon hover:bg-hover hover:text-ink"
                    aria-label={`Move ${PANEL_TITLE[id]} to the ${label}`}
                    title={`Move to the ${label}`}
                    onClick={() => move(id, edge)}
                  >
                    <Icon className="size-4" strokeWidth={1.75} />
                  </button>
                ))}
            </div>
          ))}
          <p className="border-t border-line px-3 pt-2 pb-1 text-[13px] text-muted">
            Drag a panel's tab onto another panel's edge to place it there, or onto its tabs to join
            them.
          </p>
          <button
            type="button"
            className="w-full px-3 py-2 text-left text-ink hover:bg-hover"
            onClick={() => {
              if (api) {
                api.clear();
                applyPreset(api, "split");
              }
              setOpen(false);
            }}
          >
            Reset layout
          </button>
        </div>
      )}
    </div>
  );
}

export function PanelEmpty({ children }: { children: ReactNode }) {
  return (
    <div className="grid size-full place-items-center px-8 text-center text-[14px] text-muted">
      <p className="max-w-xs">{children}</p>
    </div>
  );
}

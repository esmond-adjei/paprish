"use client";

import {
  type DockviewApi,
  type DockviewDidDropEvent,
  DockviewReact,
  type DockviewReadyEvent,
  type DockviewTheme,
  type IDockviewHeaderActionsProps,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
  type IWatermarkPanelProps,
} from "dockview-react";
import "dockview-react/dist/styles/dockview.css";
import { type LucideIcon, PanelTopOpen, SquareArrowOutUpRight, X } from "lucide-react";
import { type DragEvent, type FunctionComponent, useCallback, useEffect, useState } from "react";
import { createSlots, SlotsContext, useSetHeaderSlot } from "@/components/PanelHeader";
import { IconButton } from "@/components/ui/IconButton";
import {
  CardsWindow,
  DetailsWindow,
  MapWindow,
  NotesWindow,
  OutlineWindow,
  PaperChat,
  PdfWindow,
} from "@/components/ui/WindowIcons";
import { notify } from "@/stores/notices";

export type PanelId = "map" | "pdf" | "details" | "outline" | "chat" | "notes" | "cards";

export const PANEL_TITLE: Record<PanelId, string> = {
  map: "Map",
  pdf: "PDF",
  details: "Topic details",
  outline: "Outline",
  chat: "Chat",
  notes: "Notes",
  cards: "Cards",
};
export const PANEL_ICON: Record<PanelId, LucideIcon> = {
  map: MapWindow,
  pdf: PdfWindow,
  details: DetailsWindow,
  outline: OutlineWindow,
  chat: PaperChat,
  notes: NotesWindow,
  cards: CardsWindow,
};
export const ORDER: PanelId[] = ["pdf", "map", "chat", "notes", "cards", "details", "outline"];
const WINDOW_DRAG = "application/x-paprish-window";
const WIDTH: Partial<Record<PanelId, number>> = {
  chat: 400,
  notes: 420,
  cards: 380,
  details: 380,
  outline: 280,
};
const SAVED = "paprish.dock.v1";
const OLD_PRESET = "paprish.layout";

const theme: DockviewTheme = { name: "paprish", className: "dockview-theme-paprish", gap: 0 };

/** The window's name and drag handle; its close button sits at the row's end, as a tab may not hold a control. */
function Title({ api }: IDockviewPanelHeaderProps) {
  const Icon = PANEL_ICON[api.id as PanelId];
  return (
    <span className="dock-title" title={api.title}>
      <Icon className="size-4" strokeWidth={1.75} aria-hidden />
      <span className="sr-only">{api.title}</span>
    </span>
  );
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

const ROUND = "size-5! rounded-full! bg-hover hover:bg-pressed";

/** The window's own controls: pop it out to a window of its own or back, and close its showing panel. */
function Close({ activePanel, containerApi, group }: IDockviewHeaderActionsProps) {
  const [location, setLocation] = useState(group.api.location.type);
  useEffect(() => {
    const sub = group.api.onDidLocationChange((e) => setLocation(e.location.type));
    return () => sub.dispose();
  }, [group]);
  if (!activePanel) return null;
  const title = activePanel.title ?? "window";
  return (
    <div className="flex h-full items-center gap-1 pr-2 pl-1">
      {location === "popout" ? (
        <IconButton
          icon={PanelTopOpen}
          size="sm"
          label={`Put ${title} back`}
          className={`${ROUND} [&>svg]:size-3`}
          onClick={() => {
            const where = group.api.location;
            if (where.type === "popout") where.getWindow().close();
          }}
        />
      ) : (
        <IconButton
          icon={SquareArrowOutUpRight}
          size="sm"
          label={`Pop ${title} out`}
          className={`${ROUND} [&>svg]:size-3`}
          onClick={() => void popOut(containerApi, activePanel.id as PanelId)}
        />
      )}
      <IconButton
        icon={X}
        size="sm"
        label={`Close ${title}`}
        className={ROUND}
        onClick={() => containerApi.removePanel(activePanel)}
      />
    </div>
  );
}

/** What the main window shows with no panel in it. */
function Empty({ containerApi, group }: IWatermarkPanelProps) {
  const away = containerApi.getPopouts();
  if (group) return null;
  return (
    <div className="grid size-full place-items-center bg-page p-gutter text-center">
      <div className="grid justify-items-center gap-3">
        <p className="text-ui text-muted">
          {away.length
            ? "All your panels are in windows of their own."
            : "You have no panels open."}
        </p>
        <button
          type="button"
          className="h-control rounded-sm border border-line-strong px-3 text-ui text-ink hover:bg-hover"
          onClick={() => {
            if (away.length) for (const p of away) p.window.close();
            else split(containerApi);
          }}
        >
          {away.length ? "Bring them back" : "Reset layout"}
        </button>
      </div>
    </div>
  );
}

/** Copies the page's theme, density and fonts onto a popped-out window, and keeps them in step. */
function mirrorRoot(win: Window) {
  const copy = () => {
    const from = document.documentElement;
    const to = win.document.documentElement;
    to.className = from.className;
    for (const key of Object.keys(to.dataset)) delete to.dataset[key];
    Object.assign(to.dataset, from.dataset);
    win.document.body.className = document.body.className;
  };
  copy();
  const watch = new MutationObserver(copy);
  watch.observe(document.documentElement, { attributes: true });
  win.addEventListener("pagehide", () => watch.disconnect(), { once: true });
}

/** Moves a panel into a window of its own; false when the browser blocked the window. */
export async function popOut(api: DockviewApi, id: PanelId) {
  const panel = api.getPanel(id);
  if (!panel) return false;
  const opened = await api.addPopoutGroup(panel, { popoutUrl: "/popout.html" });
  if (!opened)
    notify({
      text: "Your browser blocked the new window. Allow pop-ups for Paprish, then try again.",
    });
  return opened;
}

export type Edge = "left" | "right" | "top" | "bottom";
const DIRECTION = { left: "left", right: "right", top: "above", bottom: "below" } as const;

export const isSplit = (present: ReadonlySet<PanelId>) =>
  present.size === 2 && present.has("map") && present.has("pdf");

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

/** Closes every panel but these, which stay as they are so the map and the PDF are not reloaded. */
function only(api: DockviewApi, want: PanelId[]) {
  for (const panel of [...api.panels])
    if (!want.includes(panel.id as PanelId)) api.removePanel(panel);
}

/** Fills the dock with one panel; one in a window of its own is brought to the front there instead. */
export function fill(api: DockviewApi, id: PanelId) {
  const where = api.getPanel(id)?.group.api.location;
  if (where?.type === "popout") {
    where.getWindow().focus();
    return;
  }
  only(api, [id]);
  add(api, id);
}

/** The map and the PDF side by side. */
export function split(api: DockviewApi) {
  only(api, ["map", "pdf"]);
  add(api, "map", { edge: "left", beside: "pdf" });
  add(api, "pdf", { edge: "right", beside: "map" });
  api.getPanel("map")?.api.setSize({ width: Math.round(api.width / 2) });
}

type Group = NonNullable<DockviewDidDropEvent["group"]>;
type Place = DockviewDidDropEvent["position"];

/** Opens or moves a panel to a side or the middle of a group, or to a side of the whole dock. */
export function place(api: DockviewApi, id: PanelId, position: Place, group?: Group) {
  const panel = api.getPanel(id);
  const edge = position === "center" ? undefined : position;
  if (panel) {
    if (panel.group === group && group.panels.length === 1) return;
    if (group) panel.api.moveTo({ group, position });
    else if (api.panels.length > 1)
      panel.api.moveTo({ group: api.addGroup({ direction: DIRECTION[edge ?? "right"] }) });
    return;
  }
  if (!group) {
    openAt(api, id, edge ?? "right");
    return;
  }
  api.addPanel({
    id,
    component: id,
    title: PANEL_TITLE[id],
    renderer: "always",
    position: { referenceGroup: group, direction: edge ? DIRECTION[edge] : "within" },
  });
}

// The browser hides what a drag carries until the drop, but a panel shows no place on top of itself.
let carried: PanelId | null = null;

/** Makes a button carry a panel, which the dock takes like a window dragged by its title. */
export const carry = (id: PanelId) => ({
  draggable: true,
  onDragStart: (e: DragEvent) => {
    carried = id;
    e.dataTransfer.setData(WINDOW_DRAG, id);
    e.dataTransfer.effectAllowed = "move";
  },
  onDragEnd: () => {
    carried = null;
  },
});

function takeDrops(api: DockviewApi) {
  api.onUnhandledDragOver((e) => {
    if (!carried || !("dataTransfer" in e.nativeEvent)) return;
    if (!e.nativeEvent.dataTransfer?.types.includes(WINDOW_DRAG)) return;
    const panel = api.getPanel(carried);
    if (!panel || panel.group !== e.group || e.group.panels.length > 1) e.accept();
  });
  api.onDidDrop((e) => {
    if (!("dataTransfer" in e.nativeEvent)) return;
    const id = e.nativeEvent.dataTransfer?.getData(WINDOW_DRAG);
    if (id && id in PANEL_TITLE) place(api, id as PanelId, e.position, e.group);
  });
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
        // A browser opens no window without a click, so panels that were popped out come back docked.
        const { popoutGroups, ...layout } = JSON.parse(saved);
        api.fromJSON(layout);
        for (const id of Object.keys(layout.panels ?? {}) as PanelId[])
          if (!api.getPanel(id) && id in PANEL_TITLE) openAt(api, id, "right");
        restored = api.panels.length > 0;
      }
    } catch {
      api.clear();
    }
    if (!restored) {
      const old = localStorage.getItem(OLD_PRESET);
      if (old === "map" || old === "read") fill(api, old === "map" ? "map" : "pdf");
      else split(api);
    }
    const report = () => {
      // Layouts saved while lone panels hid their titles bring that back; every title is a drag handle now.
      for (const group of api.groups) group.header.hidden = false;
      onPanels(new Set(api.panels.map((p) => p.id as PanelId)));
    };
    takeDrops(api);
    api.onDidAddPopoutGroup(({ window }) => mirrorRoot(window));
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
        watermarkComponent={Empty}
        disableFloatingGroups
      />
    </SlotsContext>
  );
}

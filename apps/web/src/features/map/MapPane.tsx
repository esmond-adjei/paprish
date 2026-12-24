"use client";

import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleQuestionMark,
  NotebookPen,
} from "lucide-react";
import dynamic from "next/dynamic";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTabActive } from "@/components/TabActions";
import { IconButton } from "@/components/ui/IconButton";
import { Pane, useStoredWidth } from "@/components/ui/Pane";
import { MapApiContext, newMapHandle } from "@/features/map/canvas/api";
import { loadMeasureFonts } from "@/features/map/canvas/engine/fonts";
import { buildScene } from "@/features/map/canvas/scene";
import {
  DETAILS_KEY,
  DOTS_KEY,
  type MapStore,
  primarySelection,
  useMap,
  useMapStore,
  VIEW_KEY,
} from "@/features/map/store";
import type { HookWindow } from "@/features/map/testHook";
import { layoutArgument } from "@/features/map/views/argument";
import { layoutCitations } from "@/features/map/views/citations";
import { layoutLayers } from "@/features/map/views/layers";
import { defaultCollapsed, mindChildren, mindPivot } from "@/features/map/views/mind/layout";
import { type Direction, importanceOrder, step } from "@/features/map/views/mind/navigate";
import { measureMind } from "@/features/map/views/mind/style";
import { useMindLayout } from "@/features/map/views/mind/useMindLayout";
import { spatialStep, stackStep } from "@/features/map/views/navigate";
import { layoutStack } from "@/features/map/views/stack";
import { type Laid, VIEWS, type ViewId } from "@/features/map/views/types";
import { topicMemory } from "@/lib/cards";
import { announce } from "@/lib/describe";
import { ancestors, type GraphIndex } from "@/lib/graph";
import type { Palette } from "@/lib/palette";
import { localDay } from "@/lib/reading";
import { useSearchKey } from "@/lib/searchKey";
import { useCards } from "@/stores/cards";
import type { SourceSpan } from "@/types/papergraph";
import { HoverCard } from "./panels/HoverCard";
import { Inspector } from "./panels/Inspector";
import { KeyPanel } from "./panels/KeyPanel";
import { Outline } from "./panels/Outline";
import { SearchPalette } from "./panels/SearchPalette";
import { TopicBadges } from "./panels/TopicBadges";
import { OffView, ViewBar } from "./panels/ViewBar";
import { ZoomControls } from "./panels/ZoomControls";

const Stage = dynamic(() => import("@/features/map/canvas/Stage").then((m) => m.Stage), {
  ssr: false,
});

const ARROWS: Record<string, Direction> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
};

const ROLE_DESCRIPTION: Record<ViewId, string> = {
  mind: "mind map",
  layers: "depth layers",
  argument: "argument graph",
  citations: "citation context",
  stack: "depth stack",
};

const OUTLINE_MIN = 220;
const OUTLINE_MAX = 640;

// Text is measured once per graph, so returning to a paper skips straight to drawing.
const measured = new WeakMap<GraphIndex, ReturnType<typeof measureMind>>();
const DRAWER_W = 400;
const DOCK_BELOW = 960;
const SHEET_MIN = 140;
// Room kept above a docked sheet for the view bar and a strip of map.
const SHEET_GAP = 140;

const typing = (t: EventTarget | null) =>
  (t instanceof HTMLInputElement && !["checkbox", "radio", "button"].includes(t.type)) ||
  t instanceof HTMLTextAreaElement ||
  (t instanceof HTMLElement && t.isContentEditable);

/** Starts a graph fresh; one already shown keeps its selection, so leaving the map and coming back loses nothing. */
export function showGraph(map: MapStore, index: GraphIndex, graphKey: string, bench = false) {
  const store = map.getState();
  if (store.graphKey === graphKey) return;
  store.load(graphKey, bench ? new Set() : defaultCollapsed(index), { allEdges: bench });
}

export interface MapPaneProps {
  index: GraphIndex;
  /** Changes when a different graph is shown, which resets the selection and what is open. */
  graphKey: string;
  palette: Palette | null;
  bench?: boolean;
  onOpenSource?: (spans: SourceSpan[]) => void;
  /** Topic details live in their own panel, so the map draws no drawer for them. */
  detachedDetails?: boolean;
  /** The outline lives in its own panel. */
  detachedOutline?: boolean;
  /** The dock window's title row for the view bar; absent, the bar floats over the map. */
  header?: HTMLElement | null;
  /** Topics the notes link, each with the blocks that do, and how to open the notes at one. */
  notes?: { mentions: ReadonlyMap<string, number[]>; open: (block: number) => void };
}

/** The map with its drawers, filling whatever box it is given. */
export function MapPane({
  index,
  graphKey,
  palette,
  bench = false,
  onOpenSource,
  detachedDetails = false,
  detachedOutline = false,
  header,
  notes,
}: MapPaneProps) {
  const active = useTabActive();
  const map = useMapStore();
  const graph = index.graph;
  const ready = useMap((s) => s.graphKey === graphKey);
  const collapsed = useMap((s) => s.collapsed);
  const hideFailed = useMap((s) => s.hideFailed);
  const allEdges = useMap((s) => s.allEdges);
  const selected = useMap((s) => s.selected);
  const hovered = useMap((s) => s.hovered);
  const flyTick = useMap((s) => s.flyTick);
  const framing = useMap((s) => s.framing);
  const outlineOpen = useMap((s) => s.outlineOpen) && !detachedOutline;
  const [outlineWidth, setOutlineWidth] = useStoredWidth("map.outline", 320);
  const primary = useMap(primarySelection);
  const view = useMap((s) => s.view);
  const threeD = useMap((s) => s.threeD);
  const spin = useMap((s) => s.spin);
  const dots = useMap((s) => s.dots);
  const [sizes, setSizes] = useState<ReturnType<typeof measureMind> | null>(
    () => measured.get(index) ?? null,
  );
  const mind = useMindLayout(graph, sizes, collapsed, hideFailed, ready);
  // The other views lay out in linear time on the main thread, where text can be measured exactly.
  const other = useMemo((): Laid | null => {
    if (!sizes || !ready || view === "mind") return null;
    if (view === "layers") return layoutLayers(index, { collapsed, hideFailed });
    if (view === "argument") return layoutArgument(index, { hideFailed });
    if (view === "stack") return layoutStack(index, { hideFailed });
    return layoutCitations(index, { hideFailed });
  }, [view, index, collapsed, hideFailed, sizes, ready]);
  const layout = view === "mind" ? mind : (other?.layout ?? null);
  const lines = view === "mind" ? sizes : (other?.lines ?? null);
  const [api] = useState(newMapHandle);
  const [message, setMessage] = useState("");
  const detailsOpen = useMap((s) => s.detailsOpen);
  const drawerOpen = detailsOpen && !detachedDetails;
  const pane = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  // Beside the PDF a side drawer would cover most of the map, so details dock at the bottom.
  const docked = box.w > 0 && box.w < DOCK_BELOW;
  const [sheetHeight, setSheetHeight] = useStoredWidth("map.sheet", 0);
  const sheetMax = Math.max(SHEET_MIN, box.h - SHEET_GAP);
  const clampSheet = (h: number) => Math.round(Math.min(sheetMax, Math.max(SHEET_MIN, h)));
  const sheet = clampSheet(sheetHeight || box.h * 0.45);
  const viewBar = useRef<HTMLDivElement>(null);
  const [barHeight, setBarHeight] = useState(56);
  // The view bar wraps on a narrow map, so the key opens below wherever it ends.
  useEffect(() => {
    const el = viewBar.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setBarHeight(el.offsetHeight));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // Beside the map under its title row, a drawer needs no header of its own: the row toggles it.
  const beside = header !== undefined && !docked;
  const insets = {
    left: outlineOpen ? outlineWidth : 0,
    right: drawerOpen && !docked ? DRAWER_W : 0,
    bottom: drawerOpen && docked ? sheet : 0,
  };

  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setBox({ w: entry.contentRect.width, h: entry.contentRect.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    showGraph(map, index, graphKey, bench);
  }, [graphKey, index, bench, map]);

  useEffect(() => {
    const saved = localStorage.getItem(VIEW_KEY);
    if (!bench && VIEWS.some((v) => v.id === saved)) map.getState().setView(saved as ViewId);
    // Restored after the first render, which must match the server's.
    if (localStorage.getItem(DETAILS_KEY) === "1") map.setState({ detailsOpen: true });
    if (localStorage.getItem(DOTS_KEY) === "1") map.setState({ dots: true });
  }, [bench, map]);

  useEffect(() => {
    let alive = true;
    const known = measured.get(index);
    setSizes(known ?? null);
    if (known) return;
    loadMeasureFonts().then(() => {
      if (!alive) return;
      const sized = measureMind(index, mindPivot(index), (id) =>
        mindChildren(index, id, { hideFailed: false }),
      );
      measured.set(index, sized);
      setSizes(sized);
    });
    return () => {
      alive = false;
    };
  }, [index]);

  const reachable = useMemo(() => {
    const out = new Set<string>();
    const walk = (id: string) => {
      out.add(id);
      for (const c of mindChildren(index, id, { hideFailed })) walk(c);
    };
    walk(mindPivot(index));
    return out;
  }, [index, hideFailed]);

  const paperId = index.paperId;
  const remembering = useMap((s) => s.memory) && paperId !== undefined;
  const cards = useCards((s) => (paperId ? s.decks[paperId]?.cards : undefined));
  useEffect(() => {
    if (remembering && paperId)
      void useCards
        .getState()
        .load(paperId)
        .catch(() => {});
  }, [remembering, paperId]);
  const memory = useMemo(
    () => (remembering && cards ? topicMemory(cards, index, localDay()) : null),
    [remembering, cards, index],
  );

  const scene = useMemo(
    () =>
      layout && palette && lines
        ? buildScene({
            index,
            layout,
            lines,
            palette,
            selected,
            hovered,
            hideFailed,
            allEdges,
            fade: memory?.strength,
          })
        : null,
    [index, layout, lines, palette, selected, hovered, hideFailed, allEdges, memory],
  );

  useEffect(() => {
    if (!primary) return;
    const hiddenBy = ancestors(index, primary).filter((a) => collapsed.has(a));
    if (hiddenBy.length) map.getState().expand(hiddenBy);
  }, [primary, index, collapsed, map]);

  useEffect(() => {
    const n = primary ? index.byId.get(primary) : undefined;
    if (!n) return setMessage("");
    const shown = view === "mind" ? reachable.has(n.id) : Boolean(layout?.placed.has(n.id));
    setMessage(announce(n, shown, `the ${ROLE_DESCRIPTION[view]} view`));
  }, [primary, index, reachable, view, layout]);

  useEffect(() => {
    if (active) (window as HookWindow).__paprish = { api, store: map, layout, index };
    map.setState({ layout, parents: index.parent });
  }, [layout, index, active, map, api]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      const store = map.getState();
      if (typing(e.target)) return;
      const chosen = VIEWS.find((v) => v.key === e.key);
      const plain = !e.altKey && !e.ctrlKey && !e.metaKey;
      if (chosen && plain) {
        store.setView(chosen.id);
      } else if (e.key.toLowerCase() === "o" && plain && !detachedOutline) {
        store.setOutline(!store.outlineOpen);
      } else if (e.key.toLowerCase() === "i" && plain && !detachedDetails) {
        store.setDetails(!store.detailsOpen);
      } else if (e.key.toLowerCase() === "d" && plain) {
        store.setThreeD(!store.threeD);
      } else if (e.key.toLowerCase() === "r" && plain && store.threeD) {
        api.current?.fit();
      } else if (e.key === "/" && !store.panel) {
        e.preventDefault();
        store.setPanel("search");
      } else if (e.key === "Escape") {
        if (store.panel) store.setPanel(null);
        else if (store.detailsOpen && !detachedDetails) store.setDetails(false);
        else if (store.selected.length) store.select(null);
        else if (store.outlineOpen) store.setOutline(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, map, api, detachedDetails, detachedOutline]);

  const onCanvasKey = (e: KeyboardEvent<HTMLElement>) => {
    if (!layout || e.altKey || e.ctrlKey || e.metaKey) return;
    const store = map.getState();
    const current = primarySelection(store);
    const select = (id: string | null) => {
      if (!id) return;
      e.preventDefault();
      store.select(id, { fly: true });
    };
    const dir = ARROWS[e.key];
    if (dir) {
      e.preventDefault();
      if (!current || !layout.placed.has(current)) return select(layout.pivot);
      return select(
        layout.view === "mind"
          ? step(index, layout, current, dir)
          : layout.view === "stack"
            ? stackStep(layout, current, dir)
            : spatialStep(layout, current, dir),
      );
    }
    switch (e.key) {
      case "Tab": {
        const order = importanceOrder(index, layout);
        const at = current ? order.indexOf(current) : -1;
        const next = e.shiftKey ? (at === -1 ? order.length - 1 : at - 1) : at + 1;
        return select(order[next] ?? null);
      }
      case "Enter":
        if (current) {
          e.preventDefault();
          store.focusInspector();
        }
        return;
      case " ":
        if (current && layout.placed.get(current)?.kids && current !== layout.pivot) {
          e.preventDefault();
          const opening = store.collapsed.has(current);
          store.toggleCollapsed(current);
          if (opening) store.frameBranch(current);
        }
        return;
      case "+":
      case "=":
        e.preventDefault();
        return api.current?.zoomBy(1.4);
      case "-":
        e.preventDefault();
        return api.current?.zoomBy(1 / 1.4);
      case "0":
        e.preventDefault();
        return api.current?.fit();
    }
  };

  useSearchKey(pane, () => map.getState().setPanel("search"), 2);

  return (
    <MapApiContext value={api}>
      <div ref={pane} className="relative size-full overflow-hidden bg-page">
        <section
          data-map-dots={dots && !threeD ? "" : undefined}
          className="map-dots absolute inset-0 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the canvas region takes keys for map navigation
          tabIndex={0}
          role="application"
          aria-label={`${VIEWS.find((v) => v.id === view)?.label}. Arrow keys move between topics, Space opens or closes one, Tab walks by importance, Enter reads details, plus and minus zoom, 1 to 5 change the view, D switches 3D, ${detachedOutline ? "" : "O the outline, "}I the details.`}
          aria-roledescription={ROLE_DESCRIPTION[view]}
          onKeyDown={onCanvasKey}
          data-testid="canvas"
        >
          {layout && scene && palette ? (
            <Stage
              index={index}
              layout={layout}
              scene={scene}
              palette={palette}
              insets={insets}
              fly={{ id: primary, tick: flyTick }}
              framing={framing}
              continuous={bench}
              threeD={threeD}
              spin={spin}
            />
          ) : (
            <p className="absolute inset-0 grid place-items-center text-ui text-muted">
              Laying out the map
            </p>
          )}
        </section>
        {notes && notes.mentions.size > 0 && (
          <TopicBadges
            index={index}
            topics={notes.mentions}
            pane={pane}
            icon={NotebookPen}
            testId="note-badge"
            label={(blocks, name) =>
              `In your notes${blocks.length > 1 ? `, ${blocks.length} places` : ""}: ${name}`
            }
            onOpen={(blocks) => blocks[0] !== undefined && notes.open(blocks[0])}
          />
        )}
        {memory && paperId && memory.asks.size > 0 && (
          <TopicBadges
            index={index}
            topics={memory.asks}
            pane={pane}
            icon={CircleQuestionMark}
            side="left"
            testId="ask-badge"
            label={(cards, name) =>
              `Ask me about ${name}${cards.length > 1 ? `, ${cards.length} questions` : ""}`
            }
            onOpen={(cards, at) =>
              useCards.getState().ask(
                paperId,
                cards.map((c) => c.id),
                at,
              )
            }
          />
        )}

        {!detachedOutline && (
          <aside
            className={outlineOpen ? "absolute inset-y-0 left-0 z-20 flex bg-page" : "sr-only"}
            // Ends above a docked details sheet, which would otherwise hide the end of the list.
            style={outlineOpen ? { bottom: insets.bottom } : undefined}
          >
            <Pane
              label="outline"
              width={outlineWidth}
              onWidth={setOutlineWidth}
              min={OUTLINE_MIN}
              max={Math.max(OUTLINE_MIN, Math.min(OUTLINE_MAX, box.w - 160))}
              edge="right"
              resizable={outlineOpen}
            >
              <Outline index={index} open={outlineOpen} panel={header !== undefined} />
            </Pane>
          </aside>
        )}

        {drawerOpen && (
          <aside
            className={`absolute right-0 bottom-0 z-20 border-line bg-page ${docked ? "left-0 border-t" : "top-0 border-l"}`}
            style={docked ? { height: sheet } : { width: DRAWER_W }}
            aria-label="Details"
          >
            {docked && (
              <SheetHandle
                height={sheet}
                min={SHEET_MIN}
                max={sheetMax}
                onHeight={(h) => setSheetHeight(clampSheet(h))}
                onReset={() => setSheetHeight(0)}
              />
            )}
            {selected.some((id) => index.byId.has(id)) ? (
              <Inspector
                index={index}
                layout={layout}
                onOpenSource={onOpenSource}
                onClose={() => map.getState().setDetails(false)}
                closeIcon={docked ? ChevronDown : ChevronRight}
                bare={beside}
              />
            ) : (
              <div className="flex h-full flex-col">
                {/* The way out stays even with nothing selected; beside the map it sits where a topic's kind would. */}
                <div
                  className={
                    beside
                      ? "flex min-h-control-sm shrink-0 items-center pt-4 pr-2 pl-gutter"
                      : "flex h-control-lg shrink-0 items-center border-b border-line pr-1 pl-gutter"
                  }
                >
                  <p className="flex-1 text-caption text-muted">Details</p>
                  <IconButton
                    icon={docked ? ChevronDown : ChevronRight}
                    size={beside ? "sm" : "md"}
                    label="Collapse details"
                    shortcut="Esc"
                    onClick={() => map.getState().setDetails(false)}
                  />
                </div>
                <p className="grid flex-1 place-items-center px-gutter text-center text-ui text-muted">
                  Select a topic on the map to see its details here.
                </p>
              </div>
            )}
          </aside>
        )}
        {/* Folded away, the drawer leaves a thin bar on its edge to pull it out again. */}
        {!detachedDetails && !drawerOpen && (
          <button
            type="button"
            aria-label="Expand details"
            title="Expand details"
            onClick={() => map.getState().setDetails(true)}
            className={`group/bar absolute z-20 flex items-center justify-center border-line bg-page text-icon hover:bg-hover hover:text-ink ${docked ? "inset-x-0 bottom-0 h-3 border-t" : "inset-y-0 right-0 w-3 border-l"}`}
          >
            {docked ? (
              <ChevronUp className="size-3" strokeWidth={2} aria-hidden />
            ) : (
              <ChevronLeft className="size-3" strokeWidth={2} aria-hidden />
            )}
          </button>
        )}

        {header === undefined ? (
          <div
            ref={viewBar}
            className="@container pointer-events-none absolute top-0 z-10 p-3"
            style={{ left: insets.left, right: insets.right }}
          >
            <ViewBar
              index={index}
              layout={layout}
              scene={scene}
              palette={palette}
              outlineToggle={!detachedOutline && !outlineOpen}
              detailsToggle={detachedDetails ? null : docked ? "below" : "side"}
            />
          </div>
        ) : (
          <>
            {header &&
              createPortal(
                <ViewBar
                  index={index}
                  layout={layout}
                  scene={scene}
                  palette={palette}
                  outlineToggle={!detachedOutline}
                  detailsToggle={detachedDetails ? null : docked ? "below" : "side"}
                  inline
                />,
                header,
              )}
            <div
              className="pointer-events-none absolute top-0 z-10 p-3"
              style={{ left: insets.left, right: insets.right }}
            >
              <OffView layout={layout} />
            </div>
          </>
        )}

        <div
          className="pointer-events-none absolute top-0 z-10 flex flex-col justify-end p-3"
          style={{ left: insets.left, right: insets.right, bottom: insets.bottom }}
          data-testid="free-area"
        >
          <div className="flex justify-end pr-2 pb-2">
            <ZoomControls index={index} />
          </div>
        </div>

        <KeyPanel
          index={index}
          view={view}
          top={header === undefined ? barHeight : 12}
          right={insets.right + 12}
        />
        <HoverCard index={index} />
        <SearchPalette index={index} />
        <p aria-live="polite" className="sr-only" data-testid="live">
          {message}
        </p>
      </div>
    </MapApiContext>
  );
}

/** The top edge of the docked details sheet: drag or arrow keys change its height, a double click resets it. */
function SheetHandle({
  height,
  min,
  max,
  onHeight,
  onReset,
}: {
  height: number;
  min: number;
  max: number;
  onHeight: (h: number) => void;
  onReset: () => void;
}) {
  const start = useRef<{ y: number; h: number } | null>(null);
  return (
    // biome-ignore lint/a11y/useSemanticElements: an hr cannot take focus or be dragged
    <div
      role="separator"
      aria-label="Resize details"
      aria-orientation="horizontal"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={height}
      tabIndex={0}
      className="group absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize touch-none"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { y: e.clientY, h: height };
      }}
      onPointerMove={(e) => {
        if (start.current) onHeight(start.current.h - (e.clientY - start.current.y));
      }}
      onPointerUp={() => {
        start.current = null;
      }}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        const step = { ArrowUp: 16, ArrowDown: -16 }[e.key];
        if (step) {
          e.preventDefault();
          onHeight(height + step);
        } else if (e.key === "Home") onHeight(min);
        else if (e.key === "End") onHeight(max);
      }}
    >
      <span className="absolute inset-x-0 top-1 h-px transition-colors duration-150 group-hover:h-0.5 group-hover:bg-accent group-focus-visible:bg-accent" />
    </div>
  );
}

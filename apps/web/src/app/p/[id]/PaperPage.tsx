"use client";

import type { DockviewApi } from "dockview-react";
import { BookOpen, Columns2, Download, ExternalLink, MessagesSquare, Network } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { button } from "@/components/Dialog";
import { iconButton } from "@/components/iconButton";
import { Menu } from "@/components/Menu";
import { TopBar } from "@/components/TopBar";
import { PaperMenuItems } from "@/features/library/PaperRow";
import { usePaperActions } from "@/features/library/usePaperActions";
import { showGraph } from "@/features/map/MapPane";
import { MapTools, OutlineToggle } from "@/features/map/panels/MapTools";
import { useMap } from "@/features/map/store";
import type { GoTo } from "@/features/reader/Reader";
import { usePoll } from "@/hooks/usePoll";
import { useTheme } from "@/hooks/useTheme";
import { ApiError, api, explain, isBusy } from "@/lib/api";
import { indexGraph } from "@/lib/graph";
import { useAsk } from "@/stores/ask";
import type { DocModel } from "@/types/docmodel";
import type { PaperGraph, SourceSpan } from "@/types/papergraph";
import {
  applyPreset,
  Dock,
  type PanelId,
  PanelsMenu,
  type Preset,
  presetOf,
  reveal as revealPanel,
} from "./Dock";
import { MapBar } from "./MapBar";
import { COMPONENTS, PanelsContext } from "./panels";

const LAYOUTS: { key: Preset; label: string; Icon: typeof Network }[] = [
  { key: "map", label: "Map", Icon: Network },
  { key: "split", label: "Both", Icon: Columns2 },
  { key: "read", label: "PDF", Icon: BookOpen },
];

const ALL_PANELS: ReadonlySet<PanelId> = new Set(["map", "pdf", "details", "outline", "chat"]);

export function PaperPage({ id }: { id: string }) {
  const router = useRouter();
  const palette = useTheme();
  const poll = usePoll(
    () => api.paper(id),
    (p) => (p === null || isBusy(p) ? 1200 : 8000),
  );
  const paper = poll.data;
  const actions = usePaperActions(poll.refresh, () => router.push("/"));
  const [dock, setDock] = useState<DockviewApi | null>(null);
  const [present, setPresent] = useState<ReadonlySet<PanelId>>(new Set());
  const [doc, setDoc] = useState<DocModel | null>(null);
  const [version, setVersion] = useState<number | null>(null);
  const [shown, setShown] = useState<{ graph: PaperGraph; version: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [goTo, setGoTo] = useState<GoTo | null>(null);
  const fromReader = useRef<string | null>(null);
  const picked = useMap((s) => s.selected.at(-1) ?? null);

  const showMap = present.has("map");
  const showPdf = present.has("pdf");
  const newest = paper?.graph_version ?? null;
  const wanted = version ?? newest;
  const hasDocument = Boolean(paper?.has_document);

  useEffect(() => {
    document.title = paper ? `${paper.title}, Paprish` : "Paprish";
  }, [paper]);

  useEffect(() => {
    if (!hasDocument) return;
    let alive = true;
    api
      .document(id)
      .then((d) => alive && setDoc(d))
      .catch((e) => alive && setProblem(explain(e)));
    return () => {
      alive = false;
    };
  }, [id, hasDocument]);

  useEffect(() => {
    if (wanted === null) return;
    let alive = true;
    api
      .graph(id, wanted)
      .then((graph) => alive && setShown({ graph, version: wanted }))
      .catch((e) => alive && setProblem(explain(e)));
    return () => {
      alive = false;
    };
  }, [id, wanted]);

  const index = useMemo(() => (shown ? indexGraph(shown.graph) : null), [shown]);

  const graphKey = shown ? `${id}@${shown.version}` : null;

  // Runs without the map on screen too, so a topic selected in another paper never leaks into this one.
  useEffect(() => {
    if (index && graphKey) showGraph(index, graphKey);
    else useMap.getState().select(null);
  }, [index, graphKey]);

  const showSource = (spans: SourceSpan[]) => {
    const boxes = spans.flatMap((s) => s.bboxes ?? []);
    if (boxes.length) setGoTo((g) => ({ boxes, tick: (g?.tick ?? 0) + 1 }));
  };

  // Selecting a topic on the map brings its quote into view, unless the click came from the PDF.
  useEffect(() => {
    const cameFromReader = fromReader.current === picked;
    fromReader.current = null;
    if (!picked || cameFromReader || !showMap || !showPdf) return;
    const boxes = index?.byId.get(picked)?.spans?.flatMap((s) => s.bboxes ?? []) ?? [];
    if (boxes.length) setGoTo((g) => ({ boxes, tick: (g?.tick ?? 0) + 1 }));
  }, [picked, index, showMap, showPdf]);

  const reveal = (id: PanelId) => {
    if (dock) revealPanel(dock, id);
  };

  const asking = useAsk((s) => s.pending?.tick);
  useEffect(() => {
    if (asking !== undefined && dock) revealPanel(dock, "chat");
  }, [asking, dock]);

  const openTopic = (node: string) => {
    reveal("map");
    fromReader.current = node;
    useMap.getState().select(node, { fly: true });
  };

  if (!paper) {
    const missing = poll.error instanceof ApiError && poll.error.status === 404;
    return (
      <main className="grid min-h-dvh place-items-center px-6 text-center text-[15px] text-muted">
        <div>
          <p>
            {missing
              ? "This paper is not in your library."
              : poll.error
                ? explain(poll.error)
                : "Opening the paper"}
          </p>
          {Boolean(poll.error) && (
            <Link href="/" className={`${button} mt-5 no-underline`}>
              Back to your library
            </Link>
          )}
        </div>
      </main>
    );
  }

  const preset = presetOf(present);
  const notice = actions.error ?? problem ?? (poll.error ? explain(poll.error) : null);
  const mapShown = showMap && index !== null;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-page">
      <TopBar paper={paper} start={mapShown && <OutlineToggle />}>
        {mapShown && <MapTools />}
        <fieldset className="flex border border-line">
          <legend className="sr-only">Layout</legend>
          {LAYOUTS.map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              aria-pressed={preset === key}
              className="flex h-8 items-center gap-1.5 px-2.5 text-[13px] text-muted hover:text-ink aria-pressed:bg-hover aria-pressed:text-ink"
              onClick={() => dock && applyPreset(dock, key)}
            >
              <Icon className="size-4" strokeWidth={1.75} />
              {label}
            </button>
          ))}
        </fieldset>
        <button
          type="button"
          className={iconButton}
          aria-label="Ask about the paper"
          title="Ask about the paper"
          aria-pressed={present.has("chat")}
          onClick={() => dock && revealPanel(dock, "chat")}
        >
          <MessagesSquare className="size-[18px]" strokeWidth={1.75} />
        </button>
        <PanelsMenu api={dock} present={present} available={ALL_PANELS} />
        <Menu label="Paper actions">
          {(item) => (
            <>
              {paper.has_pdf && (
                <a className={item} href={api.pdfUrl(id)} target="_blank" rel="noreferrer">
                  <Download className="size-4 text-icon" /> Open the PDF file
                </a>
              )}
              {paper.arxiv_id && (
                <a
                  className={item}
                  href={`https://arxiv.org/abs/${paper.arxiv_id}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink className="size-4 text-icon" /> See it on arXiv
                </a>
              )}
              <PaperMenuItems paper={paper} actions={actions} item={item} />
            </>
          )}
        </Menu>
      </TopBar>

      {notice && (
        <p role="alert" className="border-b border-line bg-surface px-4 py-2 text-[13px] text-ink">
          {notice}
        </p>
      )}
      <MapBar paper={paper} version={wanted} onVersion={setVersion} />

      <div className="min-h-0 flex-1">
        <PanelsContext
          value={{
            paper,
            doc,
            index,
            graphKey,
            palette,
            goTo,
            present,
            onOpenSource: paper.has_pdf
              ? (spans) => {
                  reveal("pdf");
                  showSource(spans);
                }
              : undefined,
            openTopic,
            retry: () => actions.retry(paper),
            build: () => actions.build(paper),
          }}
        >
          <Dock components={COMPONENTS} onReady={setDock} onPanels={setPresent} />
        </PanelsContext>
      </div>
      {actions.dialog}
    </div>
  );
}

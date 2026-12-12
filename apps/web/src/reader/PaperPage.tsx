"use client";

import type { DockviewApi, IDockviewPanelProps } from "dockview-react";
import {
  BookOpen,
  Columns2,
  Download,
  ExternalLink,
  Map as MapIcon,
  MessagesSquare,
  Network,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, use, useEffect, useMemo, useRef, useState } from "react";
import type { Palette } from "@/canvas/palette";
import { ApiError, api, explain, isBusy, needsMap } from "@/lib/api";
import type { GraphIndex } from "@/lib/graph";
import { indexGraph } from "@/lib/graph";
import { usePoll } from "@/lib/usePoll";
import { PaperMenuItems } from "@/library/LibraryPage";
import { Progress } from "@/library/Progress";
import { usePaperActions } from "@/library/usePaperActions";
import { useMap } from "@/state/store";
import type { DocModel } from "@/types/docmodel";
import type { PaperRecord } from "@/types/library";
import type { PaperGraph, SourceSpan } from "@/types/papergraph";
import { button, primaryButton } from "@/ui/Dialog";
import { Inspector } from "@/ui/Inspector";
import { Menu } from "@/ui/Menu";
import { Outline } from "@/ui/Outline";
import { iconButton, TopBar } from "@/ui/TopBar";
import { useTheme } from "@/ui/useTheme";
import { MapPane, showGraph } from "@/ui/Workspace";
import { ChatPanel } from "./Chat";
import { useChat } from "./chatStore";
import {
  applyPreset,
  Dock,
  PanelEmpty,
  type PanelId,
  PanelsMenu,
  type Preset,
  presetOf,
  reveal as revealPanel,
} from "./Dock";
import type { GoTo } from "./Reader";

const Reader = dynamic(() => import("./Reader").then((m) => m.Reader), { ssr: false });

const LAYOUTS: { key: Preset; label: string; Icon: typeof Network }[] = [
  { key: "map", label: "Map", Icon: Network },
  { key: "split", label: "Both", Icon: Columns2 },
  { key: "read", label: "PDF", Icon: BookOpen },
];

interface Panels {
  paper: PaperRecord;
  doc: DocModel | null;
  index: GraphIndex | null;
  graphKey: string | null;
  palette: Palette | null;
  goTo: GoTo | null;
  present: ReadonlySet<PanelId>;
  onOpenSource?: (spans: SourceSpan[]) => void;
  openTopic: (node: string) => void;
  retry: () => void;
  build: () => void;
}

const PanelsContext = createContext<Panels | null>(null);
const usePanels = () => {
  const value = use(PanelsContext);
  if (!value) throw new Error("panel outside the paper page");
  return value;
};

function MapPanel(_: IDockviewPanelProps) {
  const p = usePanels();
  if (!p.index || !p.graphKey)
    return <Waiting paper={p.paper} onRetry={p.retry} onBuild={p.build} />;
  return (
    <MapPane
      index={p.index}
      graphKey={p.graphKey}
      palette={p.palette}
      onOpenSource={p.onOpenSource}
      detachedDetails={p.present.has("details")}
      detachedOutline={p.present.has("outline")}
    />
  );
}

function PdfPanel(_: IDockviewPanelProps) {
  const p = usePanels();
  if (!p.paper.has_pdf) return <Waiting paper={p.paper} onRetry={p.retry} />;
  return (
    <Reader
      paper={p.paper}
      doc={p.doc}
      index={p.index}
      goTo={p.goTo}
      besideMap={p.present.has("map") && p.index !== null}
      onTopic={p.openTopic}
    />
  );
}

function DetailsPanel(_: IDockviewPanelProps) {
  const p = usePanels();
  const selected = useMap((s) => s.selected.length > 0);
  const layout = useMap((s) => s.mindLayout);
  if (!p.index) return <PanelEmpty>Topic details appear here once the paper has a map.</PanelEmpty>;
  if (!selected)
    return <PanelEmpty>Select a topic on the map or a highlight in the PDF.</PanelEmpty>;
  return (
    <aside className="size-full overflow-hidden bg-page" aria-label="Details">
      <Inspector index={p.index} layout={layout} onOpenSource={p.onOpenSource} />
    </aside>
  );
}

function OutlinePanel(_: IDockviewPanelProps) {
  const p = usePanels();
  if (!p.index) return <PanelEmpty>The outline appears here once the paper has a map.</PanelEmpty>;
  return (
    <div className="size-full bg-page">
      <Outline index={p.index} open panel />
    </div>
  );
}

function AskPanel(_: IDockviewPanelProps) {
  const p = usePanels();
  return <ChatPanel paperId={p.paper.id} doc={p.doc} onOpenSource={p.onOpenSource} />;
}

const COMPONENTS = {
  map: MapPanel,
  pdf: PdfPanel,
  details: DetailsPanel,
  outline: OutlinePanel,
  chat: AskPanel,
};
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

  const asking = useChat((s) => s.pending?.tick);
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

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-page">
      <TopBar paper={paper} map={showMap && index !== null}>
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

/** Progress of a rebuild, a failed one, and the choice of an earlier map; absent when there is nothing to say. */
function MapBar({
  paper,
  version,
  onVersion,
}: {
  paper: PaperRecord;
  version: number | null;
  onVersion: (version: number | null) => void;
}) {
  const newest = paper.graph_version ?? 0;
  if (!newest || (newest < 2 && !isBusy(paper) && paper.status !== "failed")) return null;
  return (
    <div className="flex items-center gap-4 border-b border-line px-4 py-2 text-[13px] text-muted">
      {isBusy(paper) && (
        <div className="w-80">
          <Progress paper={paper} />
        </div>
      )}
      {paper.status === "failed" && <span>The new map could not be built. {paper.error}</span>}
      {newest > 1 && (
        <label className="ml-auto flex items-center gap-2">
          Map version
          <select
            className="h-7 border border-line bg-surface px-1.5 text-ink"
            value={version ?? newest}
            onChange={(e) => {
              const v = Number(e.target.value);
              onVersion(v === newest ? null : v);
            }}
          >
            {Array.from({ length: newest }, (_, i) => newest - i).map((v) => (
              <option key={v} value={v}>
                {v === newest ? `${v}, newest` : v}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

const MAPPING: ReadonlySet<PaperRecord["status"]> = new Set(["extracting", "verifying"]);

function Waiting({
  paper,
  onRetry,
  onBuild,
}: {
  paper: PaperRecord;
  onRetry: () => void;
  onBuild?: () => void;
}) {
  if (onBuild && needsMap(paper))
    return (
      <div className="grid size-full place-items-center px-8" data-testid="no-map">
        <div className="max-w-sm text-[14px] text-body">
          <p className="text-[15px] text-ink">No map yet</p>
          <p className="mt-2">
            The model reads the paper and maps its claims, methods, results and limits, each tied to
            the sentences it comes from. With a local model this takes several minutes.
          </p>
          <p className="mt-2 text-muted">
            Reading, highlights, notes, citations and key terms work without it.
          </p>
          <button type="button" className={`${primaryButton} mt-4`} onClick={onBuild}>
            <MapIcon className="size-4" strokeWidth={1.75} />
            Build the map
          </button>
        </div>
      </div>
    );
  return (
    <div className="grid size-full place-items-center px-8" data-testid="waiting">
      {paper.status === "failed" ? (
        <div className="max-w-sm text-center text-[14px] text-body">
          <p>
            {paper.error === "Stopped"
              ? "Getting the paper ready was stopped."
              : paper.has_document
                ? `The map could not be built. ${paper.error ?? ""}`
                : `The paper could not be read. ${paper.error ?? ""}`}
          </p>
          <button type="button" className={`${button} mt-4`} onClick={onRetry}>
            Try again
          </button>
        </div>
      ) : (
        <div className="w-full max-w-sm">
          <p className="mb-3 text-[15px] text-ink">
            {MAPPING.has(paper.status) ? "The map is being built" : "Getting the paper ready"}
          </p>
          <Progress paper={paper} />
          {paper.has_pdf && MAPPING.has(paper.status) && (
            <p className="mt-4 text-[13px] text-muted">
              This can take several minutes. You can read and highlight the PDF now.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

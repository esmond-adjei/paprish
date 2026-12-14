"use client";

import type { DockviewApi } from "dockview-react";
import {
  BookOpen,
  Columns2,
  Download,
  ExternalLink,
  GalleryVerticalEnd,
  Headphones,
  MessagesSquare,
  Network,
  Square,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useVoiceReady } from "whisper-live-client/react";
import { useStore } from "zustand";
import { Menu } from "@/components/Menu";
import { SpeechControls } from "@/components/SpeechControls";
import { TabActions, useTabActive } from "@/components/TabActions";
import { buttonClass } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Delayed, Loading, Skeleton } from "@/components/ui/Loading";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { PaperMenuItems } from "@/features/library/PaperRow";
import { usePaperActions } from "@/features/library/usePaperActions";
import { briefOf } from "@/features/map/brief";
import { showGraph } from "@/features/map/MapPane";
import { MapTools } from "@/features/map/panels/MapTools";
import { createMapStore, MapStoreProvider } from "@/features/map/store";
import type { GoTo } from "@/features/reader/Reader";
import { usePoll } from "@/hooks/usePoll";
import { useTheme } from "@/hooks/useTheme";
import { ApiError, api, explain, isBusy } from "@/lib/api";
import { type GraphIndex, indexGraph } from "@/lib/graph";
import { useAsk } from "@/stores/ask";
import { useJump } from "@/stores/jump";
import { useTabs } from "@/stores/tabs";
import { SPEECH_URL, useVoice } from "@/stores/voice";
import type { DocModel } from "@/types/docmodel";
import type { PaperRecord } from "@/types/library";
import type { PaperGraph, SourceSpan } from "@/types/papergraph";
import {
  applyPreset,
  Dock,
  type PanelId,
  PanelsMenu,
  type Preset,
  presetOf,
  reveal as revealPanel,
  toggle as togglePanel,
} from "./Dock";
import { MapBar } from "./MapBar";
import { COMPONENTS, PanelsContext } from "./panels";

const LAYOUTS: { value: Preset; label: string; icon: typeof Network }[] = [
  { value: "map", label: "Map", icon: Network },
  { value: "split", label: "Both", icon: Columns2 },
  { value: "read", label: "PDF", icon: BookOpen },
];

// What each paper last showed, so coming back to its tab draws it at once instead of loading it again.
const seen = new Map<
  string,
  { paper: PaperRecord; doc: DocModel | null; shown: { graph: PaperGraph; version: number } | null }
>();
const indexes = new WeakMap<PaperGraph, GraphIndex>();

const ALL_PANELS: ReadonlySet<PanelId> = new Set([
  "map",
  "pdf",
  "details",
  "outline",
  "chat",
  "cards",
]);

export function PaperPage({ id }: { id: string }) {
  const router = useRouter();
  const palette = useTheme();
  const [last] = useState(() => seen.get(id));
  const poll = usePoll(
    () => api.paper(id),
    (p) => (p === null || isBusy(p) ? 1200 : 8000),
    last?.paper ?? null,
  );
  const paper = poll.data;
  const actions = usePaperActions(poll.refresh, () => router.push("/"));
  const [dock, setDock] = useState<DockviewApi | null>(null);
  const [present, setPresent] = useState<ReadonlySet<PanelId>>(new Set());
  const [doc, setDoc] = useState<DocModel | null>(last?.doc ?? null);
  const [version, setVersion] = useState<number | null>(null);
  const [shown, setShown] = useState<{ graph: PaperGraph; version: number } | null>(
    last?.shown ?? null,
  );
  const [problem, setProblem] = useState<string | null>(null);
  const [goTo, setGoTo] = useState<GoTo | null>(null);
  const fromReader = useRef<string | null>(null);
  const [map] = useState(createMapStore);
  const picked = useStore(map, (s) => s.selected.at(-1) ?? null);
  const active = useTabActive();

  const showMap = present.has("map");
  const showPdf = present.has("pdf");
  const newest = paper?.graph_version ?? null;
  const wanted = version ?? newest;
  const hasDocument = Boolean(paper?.has_document);

  useEffect(() => {
    const known = useTabs.getState().papers.find((t) => t.id === id);
    useTabs.getState().open({
      id,
      title: paper?.title ?? known?.title ?? "Opening the paper",
      kind: paper?.kind ?? known?.kind,
    });
  }, [paper, id]);

  useEffect(() => {
    if (!hasDocument || last?.doc) return;
    let alive = true;
    api
      .document(id)
      .then((d) => alive && setDoc(d))
      .catch((e) => alive && setProblem(explain(e)));
    return () => {
      alive = false;
    };
  }, [id, hasDocument, last]);

  useEffect(() => {
    if (wanted === null || shown?.version === wanted) return;
    let alive = true;
    api
      .graph(id, wanted)
      .then((graph) => alive && setShown({ graph, version: wanted }))
      .catch((e) => alive && setProblem(explain(e)));
    return () => {
      alive = false;
    };
  }, [id, wanted, shown?.version]);

  const index = useMemo(() => {
    if (!shown) return null;
    const known = indexes.get(shown.graph) ?? indexGraph(shown.graph);
    indexes.set(shown.graph, known);
    return known;
  }, [shown]);

  useEffect(() => {
    if (paper) seen.set(id, { paper, doc, shown });
  }, [id, paper, doc, shown]);

  const graphKey = shown ? `${id}@${shown.version}` : null;

  // Runs without the map on screen too, so a topic selected in another paper never leaks into this one.
  useEffect(() => {
    if (index && graphKey) showGraph(map, index, graphKey);
    else map.getState().select(null);
  }, [index, graphKey, map]);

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

  const voice = useVoiceReady(SPEECH_URL);
  const briefKey = `brief:${id}`;
  const brief = useMemo(() => (index ? briefOf(index) : []), [index]);
  const briefing = useVoice((s) => s.reading === briefKey);
  const briefPiece = useVoice((s) => (s.reading === briefKey ? s.piece : -1));
  // Each part of the brief shows its topic, opening the branches above it.
  useEffect(() => {
    const topic = brief[briefPiece]?.id;
    if (!topic || !index) return;
    const above: string[] = [];
    for (let at = index.parent.get(topic); at; at = index.parent.get(at)) above.push(at);
    map.getState().expand(above);
    map.getState().select(topic, { fly: true });
  }, [briefPiece, brief, index, map]);
  useEffect(
    () => () => {
      const voice = useVoice.getState();
      if (voice.reading === briefKey) voice.stop();
    },
    [briefKey],
  );

  const reveal = (id: PanelId) => {
    if (dock) revealPanel(dock, id);
  };

  // A sentence picked from an answer across the library, shown once the paper and its PDF can take it.
  const jump = useJump((s) => (s.to?.paperId === id ? s.to.tick : undefined));
  useEffect(() => {
    if (jump === undefined || !active || !dock || !paper?.has_pdf) return;
    const boxes = useJump.getState().take(id);
    if (!boxes?.length) return;
    revealPanel(dock, "pdf");
    setGoTo((g) => ({ boxes, tick: (g?.tick ?? 0) + 1 }));
  }, [jump, active, dock, paper?.has_pdf, id]);

  const asking = useAsk((s) => s.pending?.tick);
  useEffect(() => {
    if (asking !== undefined && dock && active) revealPanel(dock, "chat");
  }, [asking, dock, active]);

  const openTopic = (node: string) => {
    reveal("map");
    fromReader.current = node;
    map.getState().select(node, { fly: true });
  };

  if (!paper && !poll.error)
    return (
      <Delayed>
        <Loading label="Opening the paper">
          <div className="flex h-full">
            <div className="flex flex-1 justify-center overflow-hidden bg-subtle pt-6">
              <Skeleton className="aspect-[8.5/11] w-[min(42rem,90%)] self-start" />
            </div>
            <div className="hidden flex-1 flex-col gap-3 border-l border-line p-gutter md:flex">
              {[60, 85, 45, 70].map((w) => (
                <Skeleton key={w} className="h-3" style={{ width: `${w}%` }} />
              ))}
            </div>
          </div>
        </Loading>
      </Delayed>
    );
  if (!paper) {
    const missing = poll.error instanceof ApiError && poll.error.status === 404;
    return (
      <main className="grid h-full place-items-center px-6 text-center text-reading text-muted">
        <div>
          <p>{missing ? "This paper is not in your library." : explain(poll.error)}</p>
          <Link href="/" className={`${buttonClass()} mt-5`}>
            Back to your library
          </Link>
        </div>
      </main>
    );
  }

  const preset = presetOf(present);
  const notice = actions.error ?? problem ?? (poll.error ? explain(poll.error) : null);
  const mapShown = showMap && index !== null;

  return (
    <MapStoreProvider value={map}>
      <div className="flex h-full flex-col overflow-hidden bg-page">
        <TabActions>
          {mapShown && <MapTools />}
          <SegmentedControl
            label="Layout"
            value={preset}
            onChange={(key) => dock && applyPreset(dock, key)}
            options={LAYOUTS}
          />
          {voice && brief.length > 1 && (
            <IconButton
              icon={briefing ? Square : Headphones}
              label={briefing ? "Stop the brief" : "Listen to a brief of the paper"}
              pressed={briefing}
              onClick={() =>
                briefing
                  ? useVoice.getState().stop()
                  : useVoice.getState().read(
                      briefKey,
                      brief.map((b) => b.text),
                      id,
                    )
              }
            />
          )}
          <IconButton
            icon={GalleryVerticalEnd}
            label="Test yourself with cards"
            pressed={present.has("cards")}
            onClick={() => dock && togglePanel(dock, "cards")}
          />
          <IconButton
            icon={MessagesSquare}
            label="Ask about the paper"
            pressed={present.has("chat")}
            onClick={() => dock && togglePanel(dock, "chat")}
          />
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
        </TabActions>

        {notice && (
          <p
            role="alert"
            className="border-b border-line bg-surface px-4 py-2 text-caption text-ink"
          >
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
      {briefing && (
        <SpeechControls className="fixed bottom-4 left-1/2 z-(--layer-popover) -translate-x-1/2 shadow-overlay" />
      )}
    </MapStoreProvider>
  );
}

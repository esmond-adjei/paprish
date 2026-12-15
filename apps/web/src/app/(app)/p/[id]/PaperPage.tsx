"use client";

import type { DockviewApi } from "dockview-react";
import {
  AudioLines,
  Columns2,
  Copy,
  Download,
  Globe,
  type LucideIcon,
  SquareArrowOutUpRight,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useVoiceReady } from "whisper-live-client/react";
import { useStore } from "zustand";
import { Menu, SubMenu } from "@/components/Menu";
import { SpeechControls } from "@/components/SpeechControls";
import { TabActions, useTabActive } from "@/components/TabActions";
import { buttonClass } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Delayed, Loading, Skeleton } from "@/components/ui/Loading";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import {
  CardsWindow,
  MapWindow,
  NotesWindow,
  PaperChat,
  PdfWindow,
} from "@/components/ui/WindowIcons";
import { PaperMenuItems } from "@/features/library/PaperRow";
import { usePaperActions } from "@/features/library/usePaperActions";
import { briefOf } from "@/features/map/brief";
import { applyEdits } from "@/features/map/edits/apply";
import { applyLens, lensKey, useLens } from "@/features/map/lens/store";
import { showGraph } from "@/features/map/MapPane";
import { createMapStore, MapStoreProvider } from "@/features/map/store";
import type { GoTo } from "@/features/reader/Reader";
import { usePoll } from "@/hooks/usePoll";
import { useTheme } from "@/hooks/useTheme";
import { ApiError, api, explain, isBusy } from "@/lib/api";
import { download, safeName } from "@/lib/download";
import { type GraphIndex, indexGraph } from "@/lib/graph";
import { useAsk } from "@/stores/ask";
import { editsFor, useEdits } from "@/stores/edits";
import { useFocus } from "@/stores/focus";
import { useJump } from "@/stores/jump";
import { useNoteInbox } from "@/stores/noteInbox";
import { notify, useNotices } from "@/stores/notices";
import { useReading } from "@/stores/reading";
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

const FRAME =
  "mr-2 flex items-center gap-0.5 rounded-sm border border-line bg-page p-0.5 [&_button]:rounded-xs [&_label]:rounded-xs";

const LAYOUTS: { value: Preset; label: string; icon: LucideIcon }[] = [
  { value: "map", label: "Map", icon: MapWindow },
  { value: "split", label: "Both", icon: Columns2 },
  { value: "read", label: "PDF", icon: PdfWindow },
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
  "notes",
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

  // The library opens a paper on its PDF, map or notes with ?show=, taken once and then dropped from the address.
  useEffect(() => {
    if (!dock || !active) return;
    const show = new URLSearchParams(window.location.search).get("show");
    if (show === "notes") revealPanel(dock, "notes");
    else if (show === "pdf" || show === "map") applyPreset(dock, show === "pdf" ? "read" : "map");
    else return;
    router.replace(`/p/${id}`);
  }, [dock, active, id, router]);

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

  // A draft is filled in under the same version once its paper is no longer being mapped.
  const filled = shown?.graph.provenance.draft === true && paper != null && !isBusy(paper);
  useEffect(() => {
    if (wanted === null || (shown?.version === wanted && !filled)) return;
    let alive = true;
    api
      .graph(id, wanted)
      .then((graph) => alive && setShown({ graph, version: wanted }))
      .catch((e) => alive && setProblem(explain(e)));
    return () => {
      alive = false;
    };
  }, [id, wanted, shown?.version, filled]);

  useEffect(() => {
    void useEdits.getState().load(id);
  }, [id]);
  const edits = useEdits(editsFor(id));
  const wording = useLens((s) => s.wording);
  const lens = useLens((s) =>
    shown && wording !== "map" ? s.byMap[lensKey(id, wording, shown.version)] : undefined,
  );
  useEffect(() => {
    if (wording !== "map" && shown) void useLens.getState().ensure(id, wording, shown.version);
  }, [wording, id, shown]);
  const worded = lens && lens !== "making" ? lens : null;
  // The lens rewords first, so the reader's own renames still win.
  const edited = useMemo(
    () => (shown ? applyEdits(applyLens(shown.graph, worded), edits) : null),
    [shown, worded, edits],
  );

  const index = useMemo(() => {
    if (!edited) return null;
    const known = indexes.get(edited.graph) ?? {
      ...indexGraph(edited.graph),
      paperId: id,
      version: shown?.version,
      built: shown ? new Map(shown.graph.nodes.map((n) => [n.id, n])) : undefined,
      edits: edited.byNode,
      hidden: edited.hidden,
    };
    indexes.set(edited.graph, known);
    return known;
  }, [edited, id, shown]);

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
  const copyBrief = async () => {
    try {
      await navigator.clipboard.writeText(brief.map((b) => b.text).join("\n\n"));
      notify({ text: "Summary copied." });
    } catch {
      notify({ text: "The summary could not be copied." });
    }
  };
  const saveBrief = async () => {
    const making = notify({ text: "Making the summary audio…", ms: 120_000 });
    try {
      const audio = await useVoice.getState().record(
        brief.map((b) => b.text),
        id,
      );
      download(audio, `${safeName(paper?.title ?? "Paper")} - summary.wav`);
      useNotices.getState().dismiss(making, true);
      notify({ text: "Summary audio saved." });
    } catch (e) {
      useNotices.getState().dismiss(making, true);
      notify({ text: e instanceof Error ? e.message : "The summary audio could not be made." });
    }
  };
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

  useEffect(() => {
    useReading.setState((s) => ({ about: { ...s.about, [id]: { doc, index } } }));
  }, [id, doc, index]);

  const toPage = useReading((s) => s.to?.paperId === id);
  useEffect(() => {
    if (toPage && dock && active) revealPanel(dock, "pdf");
  }, [toPage, dock, active]);

  const drilling = useFocus((s) =>
    s.phase === "focus" && s.session?.paperId === id && s.session.goal.kind === "cards"
      ? s.session.startedAt
      : undefined,
  );
  useEffect(() => {
    if (drilling !== undefined && dock && active) revealPanel(dock, "cards");
  }, [drilling, dock, active]);

  const quoting = useNoteInbox((s) =>
    s.waiting.some((w) => w.paperId === id) || s.block?.paperId === id ? s.tick : undefined,
  );
  useEffect(() => {
    if (quoting !== undefined && dock && active) revealPanel(dock, "notes");
  }, [quoting, dock, active]);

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

  return (
    <MapStoreProvider value={map}>
      <div className="flex h-full flex-col overflow-hidden bg-page">
        <TabActions>
          {/* Window management, then the paper's study tools, each framed apart. */}
          <div className={FRAME}>
            <SegmentedControl
              label="Layout"
              size="tab"
              value={preset}
              onChange={(key) => dock && applyPreset(dock, key)}
              options={LAYOUTS}
            />
            <span aria-hidden className="mx-0.5 h-4 w-px bg-line" />
            <PanelsMenu api={dock} present={present} available={ALL_PANELS} size="tab" />
          </div>
          <div className={FRAME}>
            <IconButton
              size="tab"
              icon={CardsWindow}
              label="Test yourself with cards"
              pressed={present.has("cards")}
              onClick={() => dock && togglePanel(dock, "cards")}
            />
            <IconButton
              size="tab"
              icon={NotesWindow}
              label="Notes on the paper"
              pressed={present.has("notes")}
              onClick={() => dock && togglePanel(dock, "notes")}
            />
            <IconButton
              size="tab"
              icon={PaperChat}
              label="Ask about the paper"
              pressed={present.has("chat")}
              onClick={() => dock && togglePanel(dock, "chat")}
            />
          </div>
          <Menu label="Paper actions">
            {(item) => (
              <>
                {paper.has_pdf && (
                  <a className={item} href={api.pdfUrl(id)} target="_blank" rel="noreferrer">
                    <SquareArrowOutUpRight className="size-4 text-icon" /> Open the PDF file
                  </a>
                )}
                {paper.arxiv_id && (
                  <a
                    className={item}
                    href={`https://arxiv.org/abs/${paper.arxiv_id}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Globe className="size-4 text-icon" /> See it on arXiv
                  </a>
                )}
                {brief.length > 0 && (
                  <SubMenu label="Summary" icon={AudioLines} item={item}>
                    {(sub) => (
                      <>
                        <button type="button" className={sub} onClick={copyBrief}>
                          <Copy className="size-4 text-icon" /> Copy as text
                        </button>
                        <button
                          type="button"
                          className={`${sub} disabled:opacity-50`}
                          disabled={!voice}
                          title={voice ? undefined : "The speech service is not running"}
                          onClick={() => void saveBrief()}
                        >
                          <Download className="size-4 text-icon" /> Download as audio
                        </button>
                      </>
                    )}
                  </SubMenu>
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
        <MapBar
          paper={paper}
          version={wanted}
          onVersion={setVersion}
          draft={shown?.graph.provenance.draft === true}
        />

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
              brief:
                voice && brief.length > 1
                  ? {
                      playing: briefing,
                      toggle: () =>
                        briefing
                          ? useVoice.getState().stop()
                          : useVoice.getState().read(
                              briefKey,
                              brief.map((b) => b.text),
                              id,
                            ),
                    }
                  : null,
              retry: () => actions.retry(paper),
              build: () => actions.build(paper),
            }}
          >
            <Dock components={COMPONENTS} onReady={setDock} onPanels={setPresent} />
          </PanelsContext>
        </div>
        {actions.dialog}
      </div>
      {briefing && !showPdf && (
        <SpeechControls className="fixed bottom-4 left-1/2 z-(--layer-popover) -translate-x-1/2 shadow-overlay" />
      )}
    </MapStoreProvider>
  );
}

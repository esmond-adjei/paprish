"use client";

import { BookOpen, Columns2, Download, ExternalLink, Map as MapIcon, Network } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ApiError, api, explain, isBusy, needsMap } from "@/lib/api";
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
import { Menu } from "@/ui/Menu";
import { TopBar } from "@/ui/TopBar";
import { useTheme } from "@/ui/useTheme";
import { MapPane, showGraph } from "@/ui/Workspace";
import type { GoTo } from "./Reader";

const Reader = dynamic(() => import("./Reader").then((m) => m.Reader), { ssr: false });

type Layout = "map" | "split" | "read";
const LAYOUTS: { key: Layout; label: string; Icon: typeof Network }[] = [
  { key: "map", label: "Map", Icon: Network },
  { key: "split", label: "Both", Icon: Columns2 },
  { key: "read", label: "PDF", Icon: BookOpen },
];
const LAYOUT_KEY = "paprish.layout";
const SHARE_KEY = "paprish.share";
const clampShare = (v: number) => Math.min(0.7, Math.max(0.3, v));

export function PaperPage({ id }: { id: string }) {
  const router = useRouter();
  const palette = useTheme();
  const poll = usePoll(
    () => api.paper(id),
    (p) => (p === null || isBusy(p) ? 1200 : 8000),
  );
  const paper = poll.data;
  const actions = usePaperActions(poll.refresh, () => router.push("/"));
  const [layout, setLayoutState] = useState<Layout>("split");
  const [share, setShare] = useState(0.5);
  const [doc, setDoc] = useState<DocModel | null>(null);
  const [version, setVersion] = useState<number | null>(null);
  const [shown, setShown] = useState<{ graph: PaperGraph; version: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [goTo, setGoTo] = useState<GoTo | null>(null);
  const split = useRef<HTMLDivElement>(null);
  const fromReader = useRef<string | null>(null);
  const picked = useMap((s) => s.selected.at(-1) ?? null);

  const newest = paper?.graph_version ?? null;
  const wanted = version ?? newest;
  const hasDocument = Boolean(paper?.has_document);

  useEffect(() => {
    const saved = localStorage.getItem(LAYOUT_KEY) as Layout | null;
    if (saved && LAYOUTS.some((l) => l.key === saved)) setLayoutState(saved);
    setShare(clampShare(Number(localStorage.getItem(SHARE_KEY)) || 0.5));
  }, []);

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
    if (!picked || cameFromReader || layout !== "split") return;
    const boxes = index?.byId.get(picked)?.spans?.flatMap((s) => s.bboxes ?? []) ?? [];
    if (boxes.length) setGoTo((g) => ({ boxes, tick: (g?.tick ?? 0) + 1 }));
  }, [picked, index, layout]);

  const setLayout = (next: Layout) => {
    localStorage.setItem(LAYOUT_KEY, next);
    setLayoutState(next);
  };

  const openTopic = (node: string) => {
    if (layout !== "split") setLayout("split");
    fromReader.current = node;
    useMap.getState().select(node, { fly: true });
  };

  const resize = (value: number) => {
    const next = clampShare(value);
    localStorage.setItem(SHARE_KEY, String(next));
    setShare(next);
  };

  const onDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = split.current?.getBoundingClientRect();
    if (!r || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    resize((e.clientX - r.left) / r.width);
  };

  const onDividerKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowLeft") resize(share - 0.05);
    else if (e.key === "ArrowRight") resize(share + 0.05);
    else return;
    e.preventDefault();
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

  const showMap = layout !== "read";
  const showPdf = layout !== "map";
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
              aria-pressed={layout === key}
              className="flex h-8 items-center gap-1.5 px-2.5 text-[13px] text-muted hover:text-ink aria-pressed:bg-hover aria-pressed:text-ink"
              onClick={() => setLayout(key)}
            >
              <Icon className="size-4" strokeWidth={1.75} />
              {label}
            </button>
          ))}
        </fieldset>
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

      <div ref={split} className="flex min-h-0 flex-1">
        {showMap && (
          <div className="relative min-w-0" style={{ width: showPdf ? `${share * 100}%` : "100%" }}>
            {index && graphKey ? (
              <MapPane
                index={index}
                graphKey={graphKey}
                palette={palette}
                onOpenSource={
                  paper.has_pdf
                    ? (spans) => {
                        if (layout === "map") setLayout("split");
                        showSource(spans);
                      }
                    : undefined
                }
              />
            ) : (
              <Waiting
                paper={paper}
                onRetry={() => actions.retry(paper)}
                onBuild={() => actions.build(paper)}
              />
            )}
          </div>
        )}
        {showMap && showPdf && (
          // biome-ignore lint/a11y/useSemanticElements: an hr cannot be dragged or focused
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Resize the map and the PDF"
            aria-valuenow={Math.round(share * 100)}
            aria-valuemin={30}
            aria-valuemax={70}
            className="relative z-30 w-px shrink-0 cursor-col-resize touch-none bg-line-strong before:absolute before:inset-y-0 before:-left-1 before:w-2.5 hover:bg-accent"
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={onDrag}
            onKeyDown={onDividerKey}
          />
        )}
        {showPdf && (
          <div className="min-w-0 flex-1">
            {paper.has_pdf ? (
              <Reader
                paper={paper}
                doc={doc}
                index={index}
                goTo={goTo}
                besideMap={showMap && index !== null}
                onTopic={openTopic}
              />
            ) : (
              <Waiting paper={paper} onRetry={() => actions.retry(paper)} />
            )}
          </div>
        )}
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

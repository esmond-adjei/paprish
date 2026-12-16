"use client";

import {
  Braces,
  Download,
  FileArchive,
  FileText,
  Highlighter,
  MessageSquare,
  NotebookPen,
  NotebookText,
  Printer,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Markdown } from "@/components/Markdown";
import { Menu } from "@/components/Menu";
import { EmptyState } from "@/components/ui/EmptyState";
import { SearchField } from "@/components/ui/Field";
import { Delayed, Loading, Skeleton } from "@/components/ui/Loading";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useStored } from "@/hooks/useStored";
import { api, explain } from "@/lib/api";
import { paperMeta } from "@/lib/describe";
import { exportPaperNotes } from "@/lib/exportNotes";
import { ink } from "@/lib/palette";
import { printNotes } from "@/lib/printNotes";
import type { Annotation, BBox, Note, NoteHit, PaperRecord } from "@/types/library";
import { gather, saveLibraryJson, saveLibraryMarkdown } from "./exportLibrary";
import { kindOf } from "./kinds";

type Colour = NonNullable<Annotation["color"]>;
const COLOURS: Colour[] = ["yellow", "red", "green", "blue", "purple"];

const VIEWS = ["notebooks", "highlights"] as const;
type View = (typeof VIEWS)[number];

// A #tag starts a word; "# Heading" has a space after its #, so it is not one.
const TAG = /(?:^|[\s(])#([\p{L}\p{N}][\p{L}\p{N}_-]*)/gu;

export const tagsIn = (text: string | null | undefined) =>
  [...(text ?? "").matchAll(TAG)].map((m) => (m[1] ?? "").toLowerCase());

const noCite = () => null;

interface Entry {
  paper: PaperRecord;
  notebook: Note | null;
  highlights: Annotation[];
  /** Blocks of the notebook a search found, shown in its place. */
  passages?: NoteHit[];
}

/** Search hits grouped by paper, in the order of each paper's best hit. */
function rankedOf(hits: NoteHit[], papers: PaperRecord[], marks: Annotation[]): Entry[] {
  const byPaper = new Map(papers.map((p) => [p.id, p]));
  const byId = new Map(marks.map((m) => [m.id, m]));
  const entries = new Map<string, Required<Entry>>();
  for (const h of hits) {
    const paper = byPaper.get(h.paper_id);
    const mark = h.annotation_id ? byId.get(h.annotation_id) : null;
    if (!paper || (h.kind === "highlight" && !mark)) continue;
    let e = entries.get(paper.id);
    if (!e) {
      e = { paper, notebook: null, highlights: [], passages: [] };
      entries.set(paper.id, e);
    }
    if (mark) e.highlights.push(mark);
    else e.passages.push(h);
  }
  return [...entries.values()];
}

/** Every notebook and highlight in the library, by paper. */
function entriesOf(papers: PaperRecord[], notes: Note[], marks: Annotation[]): Entry[] {
  const byPaper = new Map(papers.map((p) => [p.id, p]));
  const entries = new Map<string, Entry>();
  const entry = (id: string) => {
    const paper = byPaper.get(id);
    if (!paper) return null;
    let e = entries.get(id);
    if (!e) {
      e = { paper, notebook: null, highlights: [] };
      entries.set(id, e);
    }
    return e;
  };
  for (const n of notes) {
    const e = n.paper_id && n.text.trim() ? entry(n.paper_id) : null;
    if (e) e.notebook = n;
  }
  for (const a of marks) entry(a.paper_id)?.highlights.push(a);
  for (const e of entries.values()) e.highlights.sort((a, b) => a.page - b.page);
  return [...entries.values()];
}

/** When the view's part of an entry last changed. */
function latest(e: Entry, view: View): string {
  if (view === "notebooks") return e.notebook?.updated_at ?? "";
  return (
    e.highlights
      .map((h) => h.updated_at)
      .sort()
      .at(-1) ?? ""
  );
}

const DAY = 86_400_000;

/** Today, Yesterday, This week, This month, then the month's name. */
export function recency(iso: string, now = new Date()): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "Earlier";
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (at.getTime() >= midnight) return "Today";
  if (at.getTime() >= midnight - DAY) return "Yesterday";
  if (at.getTime() >= midnight - 6 * DAY) return "This week";
  if (at.getFullYear() === now.getFullYear() && at.getMonth() === now.getMonth())
    return "This month";
  return at.toLocaleDateString(undefined, {
    month: "long",
    year: at.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

/** "2 hours ago", "yesterday", "3 weeks ago". */
export function ago(iso: string, now = Date.now()): string {
  const ms = new Date(iso).getTime() - now;
  if (Number.isNaN(ms)) return "";
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 365 * DAY],
    ["month", 30 * DAY],
    ["week", 7 * DAY],
    ["day", DAY],
    ["hour", 3_600_000],
    ["minute", 60_000],
  ];
  for (const [unit, size] of steps)
    if (Math.abs(ms) >= size) return relative.format(Math.round(ms / size), unit);
  return "just now";
}

/** Long content shown to a set height, with a way to see the rest. */
function Folded({ children }: { children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 1);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return (
    <div className="relative">
      <div
        ref={body}
        className={`px-5 py-4 text-ui ${open ? "" : "max-h-72 overflow-hidden"} ${!open && long ? "fold-fade" : ""}`}
      >
        {children}
      </div>
      {(long || open) && (
        <div className="flex justify-center pb-3">
          <button
            type="button"
            className="h-control-sm rounded-full border border-line bg-surface px-3 text-caption text-body hover:bg-hover hover:text-ink"
            onClick={() => setOpen(!open)}
          >
            {open ? "Show less" : "Show all"}
          </button>
        </div>
      )}
    </div>
  );
}

function CardHead({
  paper,
  aside,
  menu,
  onOpen,
}: {
  paper: PaperRecord;
  aside?: ReactNode;
  menu: ReactNode;
  onOpen: () => void;
}) {
  const kind = kindOf(paper);
  const meta = paperMeta(paper);
  return (
    <header className="flex items-start gap-3 px-5 pt-4 pb-3">
      <kind.icon
        className="mt-0.5 size-4 shrink-0"
        style={{ color: kind.color }}
        strokeWidth={1.75}
        aria-hidden
      />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <h3 className="font-sans text-ui font-medium text-ink">
          <button
            type="button"
            className="fade-lines-2 text-left hover:text-accent hover:underline"
            title="Open the paper's notes"
            onClick={onOpen}
          >
            {paper.title}
          </button>
        </h3>
        {meta && <p className="fade-end text-caption whitespace-nowrap text-muted">{meta}</p>}
      </div>
      {aside && <div className="shrink-0 pt-0.5 text-caption text-muted">{aside}</div>}
      <div className="-mt-1 -mr-2 shrink-0">{menu}</div>
    </header>
  );
}

/** Downloads one paper's notes and highlights; printing copies the notebook as its card draws it. */
function ExportMenu({
  paper,
  highlights,
  drawnIn,
  onProblem,
}: {
  paper: PaperRecord;
  highlights: Annotation[];
  /** The id of the element the notebook is drawn in, when this card shows it. */
  drawnIn: string | null;
  onProblem: (text: string | null) => void;
}) {
  const run = (work: () => Promise<void>) => () => {
    onProblem(null);
    work().catch((e) => onProblem(explain(e)));
  };
  const print = run(async () => {
    const drawn = drawnIn && document.getElementById(drawnIn);
    if (drawn)
      await printNotes(paper.title, `${window.location.origin}/p/${paper.id}`, highlights, drawn);
  });
  return (
    <Menu label={`Download the notes on ${paper.title}`} icon={Download} size="sm">
      {(item) => (
        <>
          <button
            type="button"
            className={item}
            onClick={run(() => exportPaperNotes(paper, highlights))}
          >
            <FileText className="size-4 text-icon" /> Notes as Markdown
          </button>
          {drawnIn && (
            <button type="button" className={item} onClick={print}>
              <Printer className="size-4 text-icon" /> Notes as PDF…
            </button>
          )}
        </>
      )}
    </Menu>
  );
}

function Highlight({ mark, onOpen }: { mark: Annotation; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        className="group/mark flex w-full gap-3 rounded-md px-3 py-2 text-left hover:bg-hover"
        onClick={onOpen}
      >
        <span
          aria-hidden
          className="w-1 shrink-0 self-stretch rounded-full"
          style={{ background: ink(mark.color ?? "yellow") }}
        />
        <span className="grid min-w-0 flex-1 gap-1">
          <span className="fade-lines-3 text-ui text-ink">{mark.quote}</span>
          {mark.comment && (
            <span className="flex items-start gap-1.5 text-caption text-body">
              <MessageSquare
                className="mt-0.5 size-3.5 shrink-0 text-icon"
                strokeWidth={1.75}
                aria-hidden
              />
              {mark.comment}
            </span>
          )}
        </span>
        <span className="shrink-0 pt-0.5 text-caption text-muted tabular-nums">p. {mark.page}</span>
      </button>
    </li>
  );
}

function grouped<T>(items: T[], key: (item: T) => string): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    groups.set(k, [...(groups.get(k) ?? []), item]);
  }
  return [...groups];
}

export function NotesView({
  papers,
  onOpenNotes,
  onOpenAt,
}: {
  papers: PaperRecord[];
  onOpenNotes: (paper: PaperRecord, block?: number) => void;
  onOpenAt: (paper: PaperRecord, boxes: BBox[]) => void;
}) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [marks, setMarks] = useState<Annotation[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [view, setView] = useStored<View>("paprish.notes.view", "notebooks", VIEWS);
  const [paperId, setPaperId] = useState("");
  const [colour, setColour] = useState<Colour | null>(null);
  const [tag, setTag] = useState<string | null>(null);
  const [searched, setSearched] = useState<{ q: string; hits: NoteHit[] } | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([api.notebooks(), api.allAnnotations()]).then(
      ([n, m]) => {
        if (!alive) return;
        setNotes(n);
        setMarks(m);
      },
      (e) => alive && setProblem(explain(e)),
    );
    return () => {
      alive = false;
    };
  }, []);

  const entries = useMemo(
    () => (notes && marks ? entriesOf(papers, notes, marks) : null),
    [papers, notes, marks],
  );
  const notebooks = entries?.filter((e) => e.notebook).length ?? 0;
  const highlightCount = entries?.reduce((n, e) => n + e.highlights.length, 0) ?? 0;
  // The papers this view has anything for, newest first.
  const inView = useMemo(
    () =>
      (entries ?? [])
        .filter((e) => (view === "notebooks" ? e.notebook : e.highlights.length))
        .sort((a, b) => latest(b, view).localeCompare(latest(a, view))),
    [entries, view],
  );
  const tags = useMemo(() => {
    const found = new Set<string>();
    for (const e of inView) {
      if (view === "notebooks") for (const t of tagsIn(e.notebook?.text)) found.add(t);
      else for (const h of e.highlights) for (const t of tagsIn(h.comment)) found.add(t);
    }
    return [...found].sort();
  }, [inView, view]);

  const q = query.trim().toLowerCase();
  useEffect(() => {
    if (!q) return;
    let alive = true;
    const wait = setTimeout(() => {
      api.searchNotes(q).then(
        (hits) => alive && setSearched({ q, hits }),
        // The as-you-type filter below stays in place of the ranked hits.
        () => {},
      );
    }, 250);
    return () => {
      alive = false;
      clearTimeout(wait);
    };
  }, [q]);

  const has = (...texts: (string | null | undefined)[]) =>
    !q || texts.some((t) => t?.toLowerCase().includes(q));
  const ranked = q && searched?.q === q && marks ? rankedOf(searched.hits, papers, marks) : null;
  const keepMark = (h: Annotation) =>
    (!colour || (h.color ?? "yellow") === colour) && (!tag || tagsIn(h.comment).includes(tag));
  const shown = (ranked ?? inView)
    .filter((e) => !paperId || e.paper.id === paperId)
    .map((e): Entry => {
      if (view === "notebooks") {
        if (ranked)
          return {
            ...e,
            highlights: [],
            passages: (e.passages ?? []).filter((h) => !tag || tagsIn(h.text).includes(tag)),
          };
        const notebook =
          e.notebook &&
          (!tag || tagsIn(e.notebook.text).includes(tag)) &&
          (has(e.paper.title) || has(e.notebook.text))
            ? e.notebook
            : null;
        return { ...e, notebook, highlights: [] };
      }
      if (ranked)
        return { ...e, notebook: null, passages: [], highlights: e.highlights.filter(keepMark) };
      const titled = q !== "" && has(e.paper.title);
      return {
        ...e,
        notebook: null,
        highlights: e.highlights.filter((h) => keepMark(h) && (titled || has(h.quote, h.comment))),
      };
    })
    .filter((e) => e.notebook || e.passages?.length || e.highlights.length);
  const filtering = Boolean(q || paperId || colour || tag);
  const groups = ranked
    ? [["Best matches", shown] as [string, Entry[]]]
    : grouped(shown, (e) => recency(latest(e, view)));

  const switchView = (next: View) => {
    setView(next);
    setTag(null);
    setColour(null);
  };
  const countIn = (e: Entry) => (view === "notebooks" ? null : e.highlights.length);
  const pill = (on: boolean) =>
    `flex h-control-sm items-center gap-1.5 rounded-full border px-2.5 text-caption transition-colors ${on ? "border-accent bg-selected text-ink" : "border-line text-body hover:bg-hover hover:text-ink"}`;

  return (
    <main aria-label="Notes" className="@container flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
      <div className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-gutter">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <NotebookPen className="size-4.5 shrink-0 text-icon" strokeWidth={1.75} aria-hidden />
          <h1 className="fade-end font-sans text-title font-medium text-ink">Notes</h1>
          {entries && (
            <span className="hidden text-caption whitespace-nowrap text-muted @2xl:inline">
              {notebooks} {notebooks === 1 ? "notebook" : "notebooks"} · {highlightCount}{" "}
              {highlightCount === 1 ? "highlight" : "highlights"}
            </span>
          )}
        </div>
        <div className="w-[min(22rem,40cqw)]">
          <SearchField
            label="Find in notes"
            plain
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="flex flex-1 items-center justify-end">
          {notes && marks && entries && entries.length > 0 && (
            <Menu label="Download every note" icon={Download}>
              {(item) => (
                <>
                  <button
                    type="button"
                    className={item}
                    onClick={() =>
                      saveLibraryMarkdown(gather(papers, notes, marks)).catch((e) =>
                        setProblem(explain(e)),
                      )
                    }
                  >
                    <FileArchive className="size-4 text-icon" /> Every paper's notes (Markdown, zip)
                  </button>
                  <button
                    type="button"
                    className={item}
                    onClick={() => saveLibraryJson(gather(papers, notes, marks))}
                  >
                    <Braces className="size-4 text-icon" /> Everything (JSON)
                  </button>
                </>
              )}
            </Menu>
          )}
        </div>
      </div>

      {problem && (
        <p
          role="alert"
          className="border-b border-line bg-subtle px-gutter py-2 text-caption text-ink"
        >
          {problem}
        </p>
      )}

      <div className="flex min-h-0 flex-1">
        {entries && entries.length > 0 && (
          <nav
            aria-label="Papers with notes"
            className="hidden w-64 shrink-0 flex-col overflow-y-auto border-r border-line bg-subtle py-2 @3xl:flex"
          >
            <ul className="grid gap-px px-2">
              <li>
                <button
                  type="button"
                  aria-pressed={!paperId}
                  className="flex h-control w-full items-center gap-2 rounded-sm px-2 text-left text-caption font-medium text-body hover:bg-hover aria-pressed:bg-active aria-pressed:text-ink"
                  onClick={() => setPaperId("")}
                >
                  <span className="flex-1">Every paper</span>
                  <span className="text-caption text-muted tabular-nums">{inView.length}</span>
                </button>
              </li>
              {inView.map((e) => {
                const kind = kindOf(e.paper);
                const n = countIn(e);
                return (
                  <li key={e.paper.id}>
                    <button
                      type="button"
                      aria-pressed={paperId === e.paper.id}
                      className="flex w-full items-start gap-2 rounded-sm px-2 py-1.5 text-left text-caption text-body hover:bg-hover aria-pressed:bg-active aria-pressed:text-ink"
                      onClick={() => setPaperId(paperId === e.paper.id ? "" : e.paper.id)}
                    >
                      <kind.icon
                        className="mt-0.5 size-3.5 shrink-0"
                        style={{ color: kind.color }}
                        strokeWidth={1.75}
                        aria-hidden
                      />
                      <span className="fade-lines-2 min-w-0 flex-1">{e.paper.title}</span>
                      <span className="shrink-0 text-muted tabular-nums">
                        {n ?? ago(latest(e, view)).replace(/ ago$/, "")}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          {entries && entries.length > 0 && (
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-gutter py-2">
              <div className="flex items-center rounded-md bg-subtle p-0.5 ring-1 ring-line">
                <SegmentedControl
                  label="Show"
                  size="tab"
                  value={view}
                  onChange={switchView}
                  options={[
                    { value: "notebooks", label: "Notebooks", icon: NotebookText },
                    { value: "highlights", label: "Highlights", icon: Highlighter },
                  ]}
                />
              </div>
              <select
                aria-label="Paper"
                className="h-control-sm max-w-56 rounded-sm border border-line bg-surface px-2 text-caption text-ink @3xl:hidden"
                value={paperId}
                onChange={(e) => setPaperId(e.target.value)}
              >
                <option value="">Every paper</option>
                {inView.map((e) => (
                  <option key={e.paper.id} value={e.paper.id}>
                    {e.paper.title}
                  </option>
                ))}
              </select>
              {view === "highlights" && (
                <fieldset className="flex items-center gap-0.5">
                  <legend className="sr-only">Highlight colour</legend>
                  <span className="mx-1 h-4 w-px bg-line" aria-hidden />
                  {COLOURS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={colour === c}
                      aria-label={`Only ${c} highlights`}
                      title={`Only ${c} highlights`}
                      className="grid size-control-sm place-items-center rounded-full hover:bg-hover aria-pressed:bg-active"
                      onClick={() => setColour(colour === c ? null : c)}
                    >
                      <span
                        className="size-3 rounded-full"
                        style={
                          colour === c
                            ? {
                                background: ink(c),
                                boxShadow: `0 0 0 2px var(--surface), 0 0 0 3.5px ${ink(c)}`,
                              }
                            : { background: ink(c) }
                        }
                      />
                    </button>
                  ))}
                </fieldset>
              )}
              {tags.length > 0 && (
                <fieldset className="flex flex-wrap items-center gap-1">
                  <legend className="sr-only">Tags</legend>
                  <span className="mx-1 h-4 w-px bg-line" aria-hidden />
                  {tags.map((t) => (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={tag === t}
                      className={pill(tag === t)}
                      onClick={() => setTag(tag === t ? null : t)}
                    >
                      #{t}
                    </button>
                  ))}
                </fieldset>
              )}
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto">
            {entries === null ? (
              !problem && (
                <Delayed>
                  <Loading label="Gathering your notes">
                    <div className="mx-auto grid max-w-[48rem] gap-3 px-gutter py-6">
                      <Skeleton className="h-4 w-1/2" />
                      <Skeleton className="h-28 w-full" />
                    </div>
                  </Loading>
                </Delayed>
              )
            ) : !shown.length ? (
              <EmptyState
                icon={view === "notebooks" ? NotebookText : Highlighter}
                title={
                  filtering
                    ? "Nothing matches."
                    : view === "notebooks"
                      ? "No notebooks yet"
                      : "No highlights yet"
                }
              >
                {!filtering &&
                  (view === "notebooks"
                    ? "Open a paper's notes and write; every notebook is gathered here."
                    : "Select a passage in a PDF to highlight it; every highlight is gathered here.")}
              </EmptyState>
            ) : (
              <div className="mx-auto grid max-w-[48rem] gap-8 px-gutter py-6">
                {groups.map(([label, list]) => (
                  <div key={label} className="grid gap-3">
                    <h2 className="font-sans text-caption font-medium text-muted">{label}</h2>
                    {list.map((e) => (
                      <section
                        key={e.paper.id}
                        aria-label={e.paper.title}
                        className="overflow-hidden rounded-lg border border-line bg-page"
                      >
                        <CardHead
                          paper={e.paper}
                          onOpen={() => onOpenNotes(e.paper)}
                          menu={
                            <ExportMenu
                              paper={e.paper}
                              highlights={marks?.filter((m) => m.paper_id === e.paper.id) ?? []}
                              drawnIn={e.notebook ? `notebook-${e.paper.id}` : null}
                              onProblem={setProblem}
                            />
                          }
                          aside={
                            view === "notebooks" && e.notebook ? (
                              <span title={new Date(e.notebook.updated_at).toLocaleString()}>
                                Edited {ago(e.notebook.updated_at)}
                              </span>
                            ) : view === "highlights" ? (
                              <span className="tabular-nums">
                                {e.highlights.length}{" "}
                                {e.highlights.length === 1 ? "highlight" : "highlights"}
                              </span>
                            ) : null
                          }
                        />
                        {e.passages && e.passages.length > 0 && (
                          <ul className="grid gap-1 px-3 pb-3">
                            {e.passages.map((h) => (
                              <li key={h.block}>
                                <button
                                  type="button"
                                  className="grid w-full gap-0.5 rounded-md px-3 py-2 text-left hover:bg-hover"
                                  onClick={() => onOpenNotes(e.paper, h.block ?? undefined)}
                                >
                                  <span className="fade-lines-4 text-ui whitespace-pre-line text-ink">
                                    {h.text}
                                  </span>
                                  <span className="text-caption text-muted">In the notes</span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                        {e.notebook && (
                          <div className="border-t border-line">
                            <Folded>
                              <div id={`notebook-${e.paper.id}`}>
                                <Markdown text={e.notebook.text} cite={noCite} />
                              </div>
                            </Folded>
                          </div>
                        )}
                        {view === "notebooks" &&
                          !ranked &&
                          (() => {
                            const n =
                              entries.find((x) => x.paper.id === e.paper.id)?.highlights.length ??
                              0;
                            return n > 0 ? (
                              <div className="flex border-t border-line px-5 py-2">
                                <button
                                  type="button"
                                  className="flex items-center gap-1.5 text-caption text-body hover:text-accent"
                                  onClick={() => {
                                    switchView("highlights");
                                    setPaperId(e.paper.id);
                                  }}
                                >
                                  <Highlighter
                                    className="size-3.5 text-icon"
                                    strokeWidth={1.75}
                                    aria-hidden
                                  />
                                  See its {n} {n === 1 ? "highlight" : "highlights"}
                                </button>
                              </div>
                            ) : null;
                          })()}
                        {e.highlights.length > 0 && (
                          <ul className="grid gap-px border-t border-line p-2">
                            {e.highlights.map((h) => (
                              <Highlight
                                key={h.id}
                                mark={h}
                                onOpen={() => onOpenAt(e.paper, h.bboxes ?? [])}
                              />
                            ))}
                          </ul>
                        )}
                      </section>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

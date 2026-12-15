"use client";

import { Braces, Download, FileArchive, NotebookPen } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Markdown } from "@/components/Markdown";
import { Menu } from "@/components/Menu";
import { EmptyState } from "@/components/ui/EmptyState";
import { SearchField } from "@/components/ui/Field";
import { Delayed, Loading, Skeleton } from "@/components/ui/Loading";
import { api, explain } from "@/lib/api";
import { ink } from "@/lib/palette";
import type { Annotation, BBox, Note, NoteHit, PaperRecord } from "@/types/library";
import { gather, saveLibraryJson, saveLibraryMarkdown } from "./exportLibrary";

type Colour = NonNullable<Annotation["color"]>;
const COLOURS: Colour[] = ["yellow", "red", "green", "blue", "purple"];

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

/** Every notebook and highlight in the library, newest first, by paper. */
function entriesOf(papers: PaperRecord[], notes: Note[], marks: Annotation[]): Entry[] {
  const byPaper = new Map(papers.map((p) => [p.id, p]));
  const entries = new Map<string, Entry & { latest: string }>();
  const entry = (id: string) => {
    const paper = byPaper.get(id);
    if (!paper) return null;
    let e = entries.get(id);
    if (!e) {
      e = { paper, notebook: null, highlights: [], latest: "" };
      entries.set(id, e);
    }
    return e;
  };
  for (const n of notes) {
    const e = n.paper_id && n.text.trim() ? entry(n.paper_id) : null;
    if (!e) continue;
    e.notebook = n;
    if (n.updated_at > e.latest) e.latest = n.updated_at;
  }
  for (const a of marks) {
    const e = entry(a.paper_id);
    if (!e) continue;
    e.highlights.push(a);
    if (a.updated_at > e.latest) e.latest = a.updated_at;
  }
  return [...entries.values()].sort((a, b) => b.latest.localeCompare(a.latest));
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
  const tags = useMemo(() => {
    const found = new Set<string>();
    for (const e of entries ?? []) {
      for (const t of tagsIn(e.notebook?.text)) found.add(t);
      for (const h of e.highlights) for (const t of tagsIn(h.comment)) found.add(t);
    }
    return [...found].sort();
  }, [entries]);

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
  const shown = (ranked ?? entries ?? [])
    .filter((e) => !paperId || e.paper.id === paperId)
    .map((e) => {
      if (ranked) {
        const passages = (e.passages ?? []).filter(
          (h) => !colour && (!tag || tagsIn(h.text).includes(tag)),
        );
        const highlights = e.highlights.filter(
          (h) =>
            (!colour || (h.color ?? "yellow") === colour) &&
            (!tag || tagsIn(h.comment).includes(tag)),
        );
        return { ...e, passages, highlights };
      }
      const titled = has(e.paper.title) && q !== "";
      const notebook =
        e.notebook &&
        !colour &&
        (!tag || tagsIn(e.notebook.text).includes(tag)) &&
        (titled || has(e.notebook.text))
          ? e.notebook
          : null;
      const highlights = e.highlights.filter(
        (h) =>
          (!colour || (h.color ?? "yellow") === colour) &&
          (!tag || tagsIn(h.comment).includes(tag)) &&
          (titled || has(h.quote, h.comment)),
      );
      return { ...e, notebook, highlights };
    })
    .filter((e) => e.notebook || e.passages?.length || e.highlights.length);
  const filtering = Boolean(q || paperId || colour || tag);

  const chip = (on: boolean) =>
    `flex h-control-sm items-center gap-1.5 rounded-sm border px-2 text-caption ${on ? "border-line-strong bg-selected text-ink" : "border-line text-body hover:bg-hover"}`;

  return (
    <main aria-label="Notes" className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
      <div className="grid h-14 shrink-0 grid-cols-[minmax(0,1fr)_minmax(12rem,22rem)_minmax(0,1fr)] items-center gap-3 px-gutter">
        <div className="flex min-w-0 items-center gap-2">
          <NotebookPen className="size-4.5 shrink-0 text-icon" strokeWidth={1.75} aria-hidden />
          <h1 className="fade-end font-sans text-title font-medium text-ink">Notes</h1>
          <span className="font-mono text-caption text-muted tabular-nums">{shown.length}</span>
        </div>
        <SearchField
          label="Find in notes"
          plain
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="flex items-center justify-end gap-1">
          <select
            aria-label="Paper"
            className="h-control-sm max-w-64 rounded-sm border border-line bg-surface px-2 text-caption text-ink"
            value={paperId}
            onChange={(e) => setPaperId(e.target.value)}
          >
            <option value="">Every paper</option>
            {(entries ?? []).map((e) => (
              <option key={e.paper.id} value={e.paper.id}>
                {e.paper.title}
              </option>
            ))}
          </select>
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

      {entries && entries.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-gutter pb-3">
          <fieldset className="contents">
            <legend className="sr-only">Highlight colour</legend>
            {COLOURS.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={colour === c}
                aria-label={`Only ${c} highlights`}
                className={chip(colour === c)}
                onClick={() => setColour(colour === c ? null : c)}
              >
                <span className="size-2.5 rounded-full" style={{ background: ink(c) }} />
                <span className="capitalize">{c}</span>
              </button>
            ))}
          </fieldset>
          {tags.length > 0 && (
            <fieldset className="contents">
              <legend className="sr-only">Tags</legend>
              <span className="mx-1 h-4 w-px bg-line" aria-hidden />
              {tags.map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={tag === t}
                  className={chip(tag === t)}
                  onClick={() => setTag(tag === t ? null : t)}
                >
                  #{t}
                </button>
              ))}
            </fieldset>
          )}
        </div>
      )}

      {problem && (
        <p
          role="alert"
          className="border-b border-line bg-subtle px-gutter py-2 text-caption text-ink"
        >
          {problem}
        </p>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {entries === null ? (
          !problem && (
            <Delayed>
              <Loading label="Gathering your notes">
                <div className="mx-auto grid max-w-[52rem] gap-3 px-gutter py-6">
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="h-20 w-full" />
                </div>
              </Loading>
            </Delayed>
          )
        ) : !shown.length ? (
          <EmptyState icon={NotebookPen} title={filtering ? "Nothing matches." : "No notes yet"}>
            {!filtering &&
              "Highlight a passage in a paper, or open its notes, and it will be gathered here."}
          </EmptyState>
        ) : (
          <div className="mx-auto grid max-w-[52rem] gap-8 px-gutter py-6">
            {shown.map((e) => (
              <section key={e.paper.id} aria-label={e.paper.title} className="grid gap-3">
                <button
                  type="button"
                  className="text-left font-sans text-body font-medium text-ink hover:text-accent"
                  title="Open the paper's notes"
                  onClick={() => onOpenNotes(e.paper)}
                >
                  {e.paper.title}
                </button>
                {e.passages && e.passages.length > 0 && (
                  <ul className="grid gap-1">
                    {e.passages.map((h) => (
                      <li key={h.block}>
                        <button
                          type="button"
                          className="grid w-full gap-0.5 rounded-sm border border-line bg-page px-3 py-2 text-left hover:bg-hover"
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
                  <div className="fade-lines-8 rounded-md border border-line bg-page px-4 py-3 text-ui">
                    <Markdown text={e.notebook.text} cite={noCite} />
                  </div>
                )}
                {e.highlights.length > 0 && (
                  <ul className="grid gap-1">
                    {e.highlights.map((h) => (
                      <li key={h.id}>
                        <button
                          type="button"
                          className="flex w-full gap-2.5 rounded-sm px-2 py-1.5 text-left hover:bg-hover"
                          onClick={() => onOpenAt(e.paper, h.bboxes ?? [])}
                        >
                          <span
                            className="w-1 shrink-0 rounded-full"
                            style={{ background: ink(h.color ?? "yellow") }}
                          />
                          <span className="min-w-0">
                            <span className="quote fade-lines-3 text-ui text-ink">{h.quote}</span>
                            {h.comment && (
                              <span className="block text-caption text-body">{h.comment}</span>
                            )}
                            <span className="text-caption text-muted">Page {h.page}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}

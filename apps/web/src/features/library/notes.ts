import type { Annotation, Note, NoteHit, PaperRecord } from "@/types/library";

export const VIEWS = ["notebooks", "highlights"] as const;
export type View = (typeof VIEWS)[number];

// A #tag starts a word; "# Heading" has a space after its #, so it is not one.
const TAG = /(?:^|[\s(])#([\p{L}\p{N}][\p{L}\p{N}_-]*)/gu;

export const tagsIn = (text: string | null | undefined) =>
  [...(text ?? "").matchAll(TAG)].map((m) => (m[1] ?? "").toLowerCase());

export interface Entry {
  paper: PaperRecord;
  notebook: Note | null;
  highlights: Annotation[];
  /** Blocks of the notebook a search found, shown in its place. */
  passages?: NoteHit[];
}

/** Search hits grouped by paper, in the order of each paper's best hit. */
export function rankedOf(hits: NoteHit[], papers: PaperRecord[], marks: Annotation[]): Entry[] {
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
export function entriesOf(papers: PaperRecord[], notes: Note[], marks: Annotation[]): Entry[] {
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
export function latest(e: Entry, view: View): string {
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

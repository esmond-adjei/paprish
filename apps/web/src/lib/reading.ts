import type { DocModel } from "@/types/docmodel";

/** Seconds on a page before it counts as read rather than passed by. */
export const READ_SECONDS = 20;
/** Pages read before a pace is worth saying. */
const PACE_PAGES = 3;

export type Pages = Record<number, number>;

export interface Chapter {
  title: string;
  from: number;
  to: number;
}

/** The reader's own calendar day, as the server stores it. */
export function localDay(at = new Date()): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}

export const sum = (pages: Pages) => Object.values(pages).reduce((a, b) => a + b, 0);

export const readPages = (pages: Pages) =>
  Object.keys(pages)
    .map(Number)
    .filter((p) => (pages[p] ?? 0) >= READ_SECONDS)
    .sort((a, b) => a - b);

/** Seconds a page takes this reader in this paper, or null until enough pages say. */
export function paceOf(pages: Pages): number | null {
  const read = readPages(pages);
  if (read.length < PACE_PAGES) return null;
  return read.reduce((total, p) => total + (pages[p] ?? 0), 0) / read.length;
}

/** The top-level sections by page. One that ends partway down a page shares it with the next. */
export function chaptersOf(doc: DocModel | null, of: number): Chapter[] {
  const tops = (doc?.sections ?? []).filter((s) => (s.level ?? 1) === 1 && s.title.trim());
  const height = new Map(doc?.pages.map((p) => [p.n, p.height]));
  return tops.map((s, i) => {
    const next = tops[i + 1];
    const atTop = next && (next.y ?? 0) < (height.get(next.page) ?? 792) * 0.2;
    const to = next ? next.page - (atTop ? 1 : 0) : lastPage(doc, of);
    return { title: s.title, from: s.page, to: Math.max(s.page, to) };
  });
}

/** The last section begun by a page, so a page shared by two belongs to the later one. */
export const chapterAt = (chapters: Chapter[], page: number) =>
  chapters.findLast((c) => c.from <= page && page <= c.to);

/** Where the reading ends: the page the references start on, or the last one. */
export function lastPage(doc: DocModel | null, of: number): number {
  const refs = (doc?.bibliography ?? []).flatMap((b) => b.bboxes?.map((x) => x.page) ?? []);
  return refs.length ? Math.min(of, ...refs) : of;
}

export function minutes(seconds: number): string {
  const m = Math.floor(seconds / 60);
  if (m < 1) return "<1 min";
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
}

export const clock = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

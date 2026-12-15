import { minutes } from "@/lib/reading";
import type { DuplicateCopy, DuplicateGroup, PaperRecord } from "@/types/library";
import { authorShort } from "./PaperTable";

const REASONS: Record<DuplicateGroup["reasons"][number], string> = {
  arxiv: "arXiv id",
  doi: "DOI",
  title: "title",
};

const listed = (parts: string[]) =>
  parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;

export const reasonOf = (group: DuplicateGroup) =>
  `Same ${listed(group.reasons.map((r) => REASONS[r]))}`;

export const groupKey = (group: DuplicateGroup) =>
  group.copies
    .map((c) => c.paper.id)
    .sort()
    .join(" ");

const some = (n: number, one: string) => (n ? `${n} ${one}${n === 1 ? "" : "s"}` : null);

/** What the reader has made in a copy: "4 highlights", "notes", "read for 12 min". */
export const madeIn = (c: DuplicateCopy): string[] =>
  [
    some(c.highlights ?? 0, "highlight"),
    some(c.chats ?? 0, "chat"),
    c.has_notes ? "notes" : null,
    (c.read_seconds ?? 0) >= 60 ? `read for ${minutes(c.read_seconds ?? 0)}` : null,
  ].filter((x) => x !== null);

const SOURCES: Record<PaperRecord["source"], string> = {
  upload: "Your PDF",
  arxiv: "From arXiv",
  zotero: "From Zotero",
  sample: "Sample",
};

/** A copy's facts, each marked when the copies do not all agree on it. */
export function factsOf(copies: DuplicateCopy[]): { text: string; differs: boolean }[][] {
  const rows = copies.map(({ paper: p }) => [
    SOURCES[p.source],
    authorShort(p) || null,
    p.venue || null,
    p.year ? String(p.year) : null,
    some(p.page_count ?? 0, "page"),
    p.arxiv_id ? `arXiv ${p.arxiv_id}` : p.doi ? `DOI ${p.doi}` : null,
  ]);
  return rows.map((row) =>
    row.flatMap((text, i) =>
      text ? [{ text, differs: rows.some((other) => other[i] !== text) }] : [],
    ),
  );
}

/** What merging will do, in a sentence. */
export function outcome(copies: DuplicateCopy[], keep: string): string {
  const others = copies.filter((c) => c.paper.id !== keep);
  const moved = madeIn({
    paper: (others[0] as DuplicateCopy).paper,
    highlights: others.reduce((n, c) => n + (c.highlights ?? 0), 0),
    chats: others.reduce((n, c) => n + (c.chats ?? 0), 0),
    has_notes: others.some((c) => c.has_notes),
  });
  const rest = others.length === 1 ? "the other copy goes" : `the other ${others.length} go`;
  return moved.length
    ? `${listed(moved).replace(/^./, (c) => c.toUpperCase())} will join this copy, and ${rest} to Trash.`
    : `${rest.replace(/^./, (c) => c.toUpperCase())} to Trash.`;
}

export const losesMap = (copies: DuplicateCopy[], keep: string) =>
  !copies.find((c) => c.paper.id === keep)?.paper.graph_version &&
  copies.some((c) => c.paper.graph_version);

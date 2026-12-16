import type { DuplicateCopy, DuplicateGroup, PaperRecord } from "@/types/library";
import { authorShort } from "./PaperTable";

const listed = (parts: string[]) =>
  parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;

export const groupKey = (group: DuplicateGroup) =>
  group.copies
    .map((c) => c.paper.id)
    .sort()
    .join(" ");

const some = (n: number, one: string) => (n ? `${n} ${one}${n === 1 ? "" : "s"}` : null);

const SOURCES: Record<PaperRecord["source"], string> = {
  upload: "Your PDF",
  arxiv: "From arXiv",
  zotero: "From Zotero",
  sample: "Sample",
};

/** What all copies agree on, to say once, and what sets each one apart. */
export function factsOf(copies: DuplicateCopy[]): { shared: string[]; own: string[][] } {
  const rows = copies.map(({ paper: p }) => [
    p.title,
    p.venue || null,
    authorShort(p) || null,
    p.year ? String(p.year) : null,
    some(p.page_count ?? 0, "page"),
    p.arxiv_id ? `arXiv ${p.arxiv_id}` : p.doi ? `DOI ${p.doi}` : null,
    SOURCES[p.source],
    p.collections?.length ? p.collections.join(", ") : null,
  ]);
  const agreed = (i: number) =>
    rows.every((row) => row[i]?.toLowerCase() === rows[0]?.[i]?.toLowerCase());
  const pick = (row: (string | null)[], same: boolean) =>
    row.filter((text, i): text is string => text !== null && agreed(i) === same);
  // The title heads the group, so it is only worth repeating when it differs.
  return {
    shared: pick(rows[0] ?? [], true).filter((text) => text !== copies[0]?.paper.title),
    own: rows.map((row) => pick(row, false)),
  };
}

/** What the kept copy gains, or null when there is nothing to move. */
export function gains(copies: DuplicateCopy[], keep: string): string | null {
  const others = copies.filter((c) => c.paper.id !== keep);
  const sum = (key: "highlights" | "chats") => others.reduce((n, c) => n + (c[key] ?? 0), 0);
  const moved = [
    some(sum("highlights"), "highlight"),
    some(sum("chats"), "chat"),
    others.some((c) => c.has_notes) ? "notes" : null,
  ].filter((x) => x !== null);
  return moved.length ? `Adds ${listed(moved)}` : null;
}

export const losesMap = (copies: DuplicateCopy[], keep: string) =>
  !copies.find((c) => c.paper.id === keep)?.paper.graph_version &&
  copies.some((c) => c.paper.graph_version);

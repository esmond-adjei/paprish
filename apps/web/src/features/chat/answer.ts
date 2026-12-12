import type { DocModel } from "@/types/docmodel";
import type { ChatCitation } from "@/types/library";

export const BEYOND = "Beyond the paper:";
const CITE = /\[(s\d{4})\]/g;

export type Piece = string | { cite: number; source: ChatCitation };
export interface Block {
  list: boolean;
  beyond: boolean;
  items: Piece[][];
}

/** Sources for an answer: its saved citations, or while it is still being written, sentences from the document. */
export function sourcesOf(
  text: string,
  saved: ChatCitation[] | undefined,
  doc: DocModel | null,
): Map<string, ChatCitation> {
  const out = new Map<string, ChatCitation>();
  if (saved) {
    for (const c of saved) out.set(c.sentence_id, c);
    return out;
  }
  const byId = new Map(doc?.sentences.map((s) => [s.id, s]) ?? []);
  for (const [, id = ""] of text.matchAll(CITE)) {
    const s = byId.get(id);
    if (s && !out.has(id))
      out.set(id, { sentence_id: id, quote: s.text, page: s.page, bboxes: s.bboxes ?? [] });
  }
  return out;
}

/** Paragraphs and short lists, with each cited sentence numbered in order of first mention. */
export function blocksOf(text: string, sources: Map<string, ChatCitation>): Block[] {
  const numbers = new Map<string, number>();
  const pieces = (line: string, cites: boolean): Piece[] => {
    const out: Piece[] = [];
    let last = 0;
    for (const m of line.matchAll(CITE)) {
      const id = m[1] ?? "";
      const source = sources.get(id);
      if (m.index > last) out.push(line.slice(last, m.index));
      last = m.index + m[0].length;
      if (!source || !cites) continue;
      if (!numbers.has(id)) numbers.set(id, numbers.size + 1);
      out.push({ cite: numbers.get(id) ?? 0, source });
    }
    if (last < line.length) out.push(line.slice(last));
    return out;
  };
  return text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((b) => {
      const lines = b.split("\n").map((l) => l.trim());
      const list = lines.every((l) => /^([-*]|\d+[.)])\s/.test(l));
      const beyond = b.startsWith(BEYOND);
      return {
        list,
        beyond,
        items: (list
          ? lines.map((l) => l.replace(/^([-*]|\d+[.)])\s+/, ""))
          : [lines.join(" ")]
        ).map((l) => pieces(l, !beyond)),
      };
    });
}

/** The answer as a note's text: citation markers become page numbers. */
export function noteText(text: string, sources: Map<string, ChatCitation>): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(CITE, (_, id: string) => {
      const s = sources.get(id);
      return s ? `(p. ${s.page})` : "";
    })
    .replace(/\s+([.,;:])/g, "$1")
    .trim();
}

import type { GraphIndex } from "@/lib/graph";
import type { Term } from "@/types/library";
import type { Node, NodeType, SourceSpan } from "@/types/papergraph";

export interface Card {
  id: string;
  kind: "term" | NodeType;
  front: string;
  /** What to recall, under the front. */
  ask: string;
  back: string;
  spans?: SourceSpan[];
}

export interface Seen {
  box: number;
  /** Day number, from `today()`, when the card comes back. */
  due: number;
}

export type Progress = Record<string, Seen>;

/** Days until a card in each box comes back: missed cards return the same day. */
export const WAIT = [0, 1, 3, 7, 21];

const TOPICS: [NodeType, number, string][] = [
  ["method", 3, "How does the paper do this?"],
  ["result", 4, "What did the paper find here?"],
  ["claim", 3, "What does the paper argue here?"],
  ["limitation", 2, "Why does this hold the paper back?"],
];
const SECTION = /^(method|methods|results?|claims?|limits?|limitations?)\s*:\s*/i;
const usable = (n: Node) =>
  !n.synthetic && n.verification?.status !== "failed" && !!n.summary?.trim();

/** Cards made only from what the paper's glossary and map already say: nothing is invented. */
export function deckOf(terms: Term[], index: GraphIndex | null): Card[] {
  const cards: Card[] = terms
    .filter((t) => t.meaning.trim())
    .map((t) => ({
      id: `t:${t.term.toLowerCase()}`,
      kind: "term",
      front: t.term,
      ask: "What does it mean?",
      back: t.meaning,
    }));
  if (!index) return cards;
  for (const [type, count, ask] of TOPICS)
    for (const n of index.graph.nodes
      .filter((n) => n.type === type && usable(n))
      .sort((a, b) => b.importance - a.importance)
      .slice(0, count))
      cards.push({
        id: `n:${n.id}`,
        kind: type,
        front: n.label.replace(SECTION, ""),
        ask,
        back: n.summary ?? "",
        spans: n.spans,
      });
  return cards;
}

export const today = (now = Date.now()) =>
  Math.floor((now - new Date(now).getTimezoneOffset() * 60_000) / 86_400_000);

/** The cards to go through now: new and due ones, the least known first. */
export function dueCards(cards: Card[], progress: Progress, day: number): Card[] {
  const box = (c: Card) => progress[c.id]?.box ?? -1;
  return cards
    .filter((c) => (progress[c.id]?.due ?? day) <= day)
    .map((c, i) => ({ c, i }))
    .sort((a, b) => box(a.c) - box(b.c) || a.i - b.i)
    .map(({ c }) => c);
}

export function answer(progress: Progress, id: string, knew: boolean, day: number): Progress {
  const box = knew ? Math.min((progress[id]?.box ?? 0) + 1, WAIT.length - 1) : 0;
  return { ...progress, [id]: { box, due: day + (knew ? (WAIT[box] ?? 0) : 0) } };
}

/** Days until the next card comes back, or null when none is waiting. */
export function nextDue(cards: Card[], progress: Progress, day: number): number | null {
  const dues = cards
    .map((c) => progress[c.id]?.due)
    .filter((d): d is number => d !== undefined && d > day);
  return dues.length ? Math.min(...dues) - day : null;
}

const key = (paper: string) => `paprish.cards.${paper}`;

export function loadProgress(paper: string): Progress {
  if (typeof localStorage === "undefined") return {};
  try {
    return (JSON.parse(localStorage.getItem(key(paper)) ?? "{}") as Progress) ?? {};
  } catch {
    return {};
  }
}

export function saveProgress(paper: string, progress: Progress) {
  localStorage.setItem(key(paper), JSON.stringify(progress));
}

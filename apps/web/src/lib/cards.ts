import type { GraphIndex } from "@/lib/graph";
import type {
  BBox,
  Card,
  CardKind,
  CardMemory,
  Deck,
  Judgement,
  SourceSpan,
  Sureness,
} from "@/types/library";

export const KIND: Record<CardKind, string> = {
  redacted: "Under the ink",
  result: "Call the result",
  figure: "Read the figure",
  link: "Missing link",
  forgery: "Spot the forgery",
  defend: "Defend it",
  term: "Name the term",
  versus: "Which paper?",
  own: "Your card",
};

export const SURENESS: [Sureness, string][] = [
  ["guess", "Guess"],
  ["think", "Think so"],
  ["certain", "Certain"],
];

/** Days until a card in each box is asked again, as the server has it. */
const WAIT = [0, 1, 3, 7, 21, 60];

const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
export const daysBetween = (from: string, to: string) => dayNumber(to) - dayNumber(from);

/** New, or due again. */
export const askable = (c: Card, day: string) => !c.memory || c.memory.due <= day;

/** Days until the next card comes back, or null when none is waiting. */
export function nextDue(cards: Card[], day: string): number | null {
  const dues = cards.flatMap((c) =>
    c.memory && c.memory.due > day ? [daysBetween(day, c.memory.due)] : [],
  );
  return dues.length ? Math.min(...dues) : null;
}

export interface Group {
  name: string;
  cards: Card[];
}

/** Every question of a paper, by when it is asked; empty groups are left out. */
export function grouped(deck: Deck, day: string, search = ""): Group[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const found = (c: Card) => {
    const text = `${KIND[c.kind]} ${c.prompt} ${c.passage ?? ""}`.toLowerCase();
    return words.every((w) => text.includes(w));
  };
  const groups: [string, Card[]][] = [
    ["Due", deck.cards.filter((c) => c.memory && askable(c, day))],
    ["New", deck.cards.filter((c) => !c.memory)],
    ["Not due yet", deck.cards.filter((c) => !askable(c, day))],
    ["Only in the daily five", deck.daily ?? []],
    ["Archived", deck.archived ?? []],
  ];
  return groups
    .map(([name, cards]) => ({ name, cards: cards.filter(found) }))
    .filter((g) => g.cards.length);
}

/** Puts a card where it belongs in its deck, in its old place if it had one. */
export function placed(deck: Deck, card: Card): Deck {
  const home = card.archived ? "archived" : card.kind === "versus" ? "daily" : "cards";
  const into = (key: "cards" | "daily" | "archived") => {
    const list = deck[key] ?? [];
    if (key !== home) return list.filter((c) => c.id !== card.id);
    return list.some((c) => c.id === card.id)
      ? list.map((c) => (c.id === card.id ? card : c))
      : [...list, card];
  };
  return { ...deck, cards: into("cards"), daily: into("daily"), archived: into("archived") };
}

const order = (cites: SourceSpan[]) => cites.flatMap((c) => c.sentence_ids?.[0] ?? []);

/** An explanation with its sentence ids as the source numbers the reader sees. */
export const numbered = (why: string, cites: SourceSpan[]) =>
  why.replace(/s\d{3,}/g, (id) => {
    const n = order(cites).indexOf(id);
    return n < 0 ? id : String(n + 1);
  });

/** The reverse of `numbered`. */
export const unnumbered = (why: string, cites: SourceSpan[]) =>
  why.replace(/\[([\d\s,;]+)\]/g, (all) =>
    all.replace(/\d+/g, (n) => order(cites)[Number(n) - 1] ?? n),
  );

/** How much of an answer is likely still there, from 1 just after a right answer to half when it is due. */
export function strength(m: CardMemory | null | undefined, day: string): number {
  if (!m?.correct) return 0;
  return 2 ** (-Math.max(0, daysBetween(m.last, day)) / Math.max(1, WAIT[m.box] ?? 60));
}

const normal = (s: string) =>
  s
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[̀-ͯ$\\{}]/g, "")
    .replace(/(\d),(?=\d{3})/g, "$1")
    .replace(/[×✕]/g, "x")
    .replace(/[^\p{L}\p{N}.%]+/gu, " ")
    .replace(/\.(?!\d)/g, " ")
    .replace(/\b(the|a|an|of)\b/g, " ")
    .replace(/(\d)\s*(x|%)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();

/** Edits between two words, stopping at two: one slip of the finger is forgiven, a different word is not. */
function slips(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 1) return 2;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next.push(
        Math.min(
          (row[j] ?? 0) + 1,
          (next[j - 1] ?? 0) + 1,
          (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
        ),
      );
    row = next;
  }
  return row.at(-1) ?? 0;
}

const numbers = (s: string) => (s.match(/\d+(?:\.\d+)?/g) ?? []).join(" ");

/** Whether what was typed is one of the answers, give or take case, articles, plurals and a slip in a long word. */
export function matches(typed: string, answers: string[]): boolean {
  const said = normal(typed);
  if (!said) return false;
  return answers.some((a) => {
    const want = normal(a);
    if (said === want) return true;
    if (numbers(said) !== numbers(want)) return false;
    // A unit left out still shows the number was known.
    if (numbers(want) && said === numbers(want)) return true;
    const ws = want.split(" ");
    const ss = said.split(" ");
    return (
      ws.length === ss.length &&
      ws.every((w, i) => {
        const s = ss[i] ?? "";
        return (
          s === w ||
          `${s}s` === w ||
          s === `${w}s` ||
          (w.length > 5 && !/\d/.test(w) && slips(s, w) < 2)
        );
      })
    );
  });
}

/** A passage cut around its hidden words. */
export function around(passage: string, hidden: string): [string, string] {
  const at = passage.search(
    new RegExp(`(?<![\\p{L}\\p{N}])${escaped(hidden)}(?![\\p{L}\\p{N}])`, "u"),
  );
  const from = at < 0 ? passage.indexOf(hidden) : at;
  return from < 0 ? [passage, ""] : [passage.slice(0, from), passage.slice(from + hidden.length)];
}

export const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The map topic a card asks about, or null. */
export function topicOf(card: Card, index: GraphIndex): string | null {
  if (card.link) {
    const id = card.link[card.link.blank].id;
    return index.byId.has(id) ? id : null;
  }
  const nodes = [...index.byId.values()].filter((n) => !n.synthetic);
  if (card.kind === "term") {
    const names = [card.answer, ...(card.accept ?? [])].map((s) => s.toLowerCase());
    return nodes.find((n) => names.includes(n.label.toLowerCase()))?.id ?? null;
  }
  const said = new Set(card.spans?.flatMap((s) => s.sentence_ids ?? []));
  let best: { id: string; of: number } | null = null;
  for (const n of nodes) {
    const ids = n.spans?.flatMap((s) => s.sentence_ids ?? []) ?? [];
    // The topic that rests on the fewest sentences is the most specific one.
    if (ids.some((s) => said.has(s)) && (!best || ids.length < best.of))
      best = { id: n.id, of: ids.length };
  }
  return best?.id ?? null;
}

export interface TopicMemory {
  /** From 0, forgotten or never asked, to 1; topics with nothing to ask about them are left out. */
  strength: Map<string, number>;
  /** Cards to ask now, by topic. */
  asks: Map<string, Card[]>;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** What the reader remembers of each topic: its own cards and everything inside it. */
export function topicMemory(cards: Card[], index: GraphIndex, day: string): TopicMemory {
  const own = new Map<string, number[]>();
  const asks = new Map<string, Card[]>();
  for (const c of cards) {
    const id = topicOf(c, index);
    if (!id) continue;
    own.set(id, [...(own.get(id) ?? []), strength(c.memory, day)]);
    if (askable(c, day)) asks.set(id, [...(asks.get(id) ?? []), c]);
  }
  const out = new Map<string, number>();
  const up = (id: string): number[] => {
    const all = [...(own.get(id) ?? []), ...(index.children.get(id) ?? []).flatMap(up)];
    if (all.length) out.set(id, mean(all));
    return all;
  };
  const down = (id: string) => {
    for (const c of index.children.get(id) ?? []) {
      const above = out.get(id);
      if (!out.has(c) && above !== undefined) out.set(c, above);
      down(c);
    }
  };
  const root = index.graph.root_id;
  up(root);
  // The whole paper's memory says nothing about a branch with no cards.
  out.delete(root);
  down(root);
  return { strength: out, asks };
}

export interface MarginAsk {
  id: string;
  page: number;
  boxes: BBox[];
  label: string;
  /** The words to ink out inside the boxes; "all" inks out the whole passage. */
  ink: string | "all" | null;
}

/** Questions that can sit beside their passage in the PDF, each passage inked while it is asked about. */
export function marginAsks(cards: Card[], day: string): MarginAsk[] {
  return cards.flatMap((c) => {
    // A forgery beside the real sentence, or a term or link out of nowhere, would answer itself.
    if (!["redacted", "result", "defend", "own"].includes(c.kind) || !askable(c, day)) return [];
    const span = c.spans?.find((s) => s.bboxes?.length);
    const page = span?.bboxes?.[0]?.page;
    if (!span?.bboxes || !page) return [];
    const ink = c.kind === "redacted" ? c.answer : c.kind === "result" ? "all" : null;
    return [{ id: c.id, page, boxes: span.bboxes, label: KIND[c.kind], ink }];
  });
}

export const ENOUGH = 5;

/** One honest sentence on how well the reader knows what they know, or null until there is enough to say. */
export function judged(levels: Judgement[]): string | null {
  const rate = (s: Sureness) => {
    const l = levels.find((x) => x.sure === s);
    return l && l.asked >= ENOUGH ? l.right / l.asked : null;
  };
  const certain = rate("certain");
  const guess = rate("guess");
  if (certain !== null && certain < 0.8)
    return `When you are certain, you are wrong ${Math.round((1 - certain) * 100)}% of the time. Take more time before choosing Certain.`;
  if (guess !== null && guess > 0.6) return "Your guesses are mostly right.";
  if (certain !== null) return "When you are certain, you are usually right.";
  return null;
}

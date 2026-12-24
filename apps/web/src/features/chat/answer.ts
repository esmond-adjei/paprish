import { CITE_HREF, FIGURE_HREF } from "@/components/Markdown";
import { splitMath } from "@/lib/math";
import type { DocModel } from "@/types/docmodel";
import type { ChatCitation, ChatFigure } from "@/types/library";

export const BEYOND = "Beyond the paper:";
const CITE = /\[(s\d{4})\]/g;
const FIGURE = /\[(fig[0-9a-z_-]+)\]/gi;

const GROUP = /\[\s*s\d{4}(?:\s*[,;\u2013\u2014-]\s*s\d{4})*\s*\]/gi;
const UNFINISHED =
  /\s*\[\s*(?:s\d{0,4}(?:\s*[,;\u2013\u2014-]\s*(?:s\d{0,4})?)*|fig[0-9a-z_-]{0,8})?\s*$/i;
/** The server's limit; a longer range keeps its two ends. */
const RANGE_MOST = 10;

/** An answer still being written: a mark cut off at the end is held back, and "[s0042, s0044-s0046]" is a mark for each, as the server saves it. */
export function whileWriting(text: string): string {
  return outsideCode(text.replace(UNFINISHED, ""), (prose) =>
    prose.replace(GROUP, (group) =>
      group
        .split(/[,;]/)
        .flatMap((item) => {
          const ends = [...item.matchAll(/\d{4}/g)].map(Number);
          const [from = 0, to = from] = ends;
          return from < to && to < from + RANGE_MOST
            ? Array.from({ length: to - from + 1 }, (_, i) => from + i)
            : ends;
        })
        .map((n) => `[s${String(n).padStart(4, "0")}]`)
        .join(""),
    ),
  );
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

/** Figures an answer points to: its saved ones, or while it is still being written, those of the document. */
export function figuresOf(
  text: string,
  saved: ChatFigure[] | undefined,
  doc: DocModel | null,
): Map<string, ChatFigure> {
  const out = new Map<string, ChatFigure>();
  if (saved) {
    for (const f of saved) out.set(f.id.toLowerCase(), f);
    return out;
  }
  const byId = new Map((doc?.figures ?? []).map((f) => [f.id.toLowerCase(), f]));
  for (const [, id = ""] of text.matchAll(FIGURE)) {
    const f = byId.get(id.toLowerCase());
    if (f && !out.has(f.id.toLowerCase()))
      out.set(f.id.toLowerCase(), {
        ...f,
        kind: f.kind ?? "figure",
        caption: f.caption ?? null,
        bboxes: f.bboxes ?? [],
      });
  }
  return out;
}

export interface Prepared {
  /** Markdown with each cited sentence as a `[n](#cite-id)` link, numbered in order of first mention. */
  main: string;
  /** The paragraph on what the paper does not say, its marks dropped, and what follows it. */
  beyond: string | null;
  after: string;
}

/** Runs `fn` on the text outside fenced code, so a mark-like string in code is left as written. */
function outsideCode(text: string, fn: (prose: string) => string): string {
  return text
    .split(/(^```[^\n]*\n[\s\S]*?(?:^```[ \t]*$|(?![\s\S])))/m)
    .map((part, i) => (i % 2 ? part : fn(part)))
    .join("");
}

/** The answer as markdown for the renderer, with its math in the delimiters remark-math reads. */
export function prepare(
  text: string,
  sources: Map<string, ChatCitation>,
  figures: Map<string, ChatFigure> = new Map(),
): Prepared {
  const numbers = new Map<string, number>();
  const cited = (prose: string, cites: boolean) => {
    const withCites = prose.replace(/\s*\[(s\d{4})\]/g, (_, id: string) => {
      if (!cites || !sources.has(id)) return "";
      if (!numbers.has(id)) numbers.set(id, numbers.size + 1);
      return ` [${numbers.get(id)}](${CITE_HREF}${id})`;
    });
    return withCites.replace(/\s*\[(fig[0-9a-z_-]+)\]/gi, (_, id: string) => {
      const f = cites ? figures.get(id.toLowerCase()) : undefined;
      return f ? ` [${f.label}](${FIGURE_HREF}${f.id})` : "";
    });
  };
  // splitMath already tells math from prices, so remark-math only sees the math and every other $ is escaped.
  const marks = (prose: string, cites: boolean) =>
    splitMath(prose)
      .map((p) =>
        p.math
          ? p.display
            ? `$$${p.tex}$$`
            : `$${p.tex}$`
          : cited(p.text, cites).replaceAll("$", "\\$"),
      )
      .join("");
  const at = text.search(new RegExp(`(^|\\n\\s*\\n)${BEYOND}`));
  if (at < 0) return { main: outsideCode(text, (t) => marks(t, true)), beyond: null, after: "" };
  const start = text.indexOf(BEYOND, at);
  const rest = text.slice(start + BEYOND.length);
  const end = rest.search(/\n\s*\n/);
  return {
    main: outsideCode(text.slice(0, start), (t) => marks(t, true)),
    beyond: outsideCode(end < 0 ? rest : rest.slice(0, end), (t) => marks(t, false)).trim(),
    after: end < 0 ? "" : outsideCode(rest.slice(end), (t) => marks(t, true)),
  };
}

/** The answer as plain text: citation markers become page numbers. */
export const noteText = (
  text: string,
  sources: Map<string, ChatCitation>,
  figures: Map<string, ChatFigure> = new Map(),
) => keptMarkdown(text.replace(/\*\*(.+?)\*\*/g, "$1"), sources, figures);

/** The answer as Markdown for the notebook, with page numbers for its citation markers. */
export function keptMarkdown(
  text: string,
  sources: Map<string, ChatCitation>,
  figures: Map<string, ChatFigure> = new Map(),
): string {
  return text
    .replace(CITE, (_, id: string) => {
      const s = sources.get(id);
      return s ? `(p. ${s.page})` : "";
    })
    .replace(/\s*\[(fig[0-9a-z_-]+)\]/gi, (_, id: string) => {
      const f = figures.get(id.toLowerCase());
      return f ? ` (${f.label}, p. ${f.page})` : "";
    })
    .replace(/\s+([.,;:])/g, "$1")
    .trim();
}

/** What taking up an offered question asks; the server knows these words. */
export const quizOn = (topic: string) => `Quiz me on ${topic}`;

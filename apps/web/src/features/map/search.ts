import type { GraphIndex } from "@/lib/graph";

export interface Hit {
  id: string;
  score: number;
  /** Where the best match was, so the result can show why it matched. */
  field: "label" | "summary" | "quote";
  snippet: string;
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");

function snippetAround(text: string, token: string, radius = 50): string {
  const at = norm(text).indexOf(token);
  if (at < 0) return text.slice(0, radius * 2);
  const start = Math.max(0, at - radius);
  const end = Math.min(text.length, at + token.length + radius);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
}

/** Every query word must appear somewhere in the node; label matches rank above summary and quote matches. */
export function searchNodes(index: GraphIndex, query: string, limit = 30): Hit[] {
  const tokens = norm(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  const hits: Hit[] = [];
  for (const n of index.graph.nodes) {
    const label = norm(n.label);
    const summary = norm(n.summary ?? "");
    const quotes = (n.spans ?? []).map((s) => s.quote);
    const quote = norm(quotes.join(" "));
    let score = 0;
    let field: Hit["field"] = "label";
    let ok = true;
    for (const t of tokens) {
      const wordStart = label.startsWith(t) || label.includes(` ${t}`);
      if (wordStart) score += 4;
      else if (label.includes(t)) score += 2.5;
      else if (summary.includes(t)) {
        score += 1.2;
        if (field === "label") field = "summary";
      } else if (quote.includes(t)) {
        score += 0.6;
        if (field === "label") field = "quote";
      } else {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    score += n.importance * 0.5;
    const first = tokens[0] ?? "";
    const snippet =
      field === "label"
        ? n.label
        : field === "summary"
          ? snippetAround(n.summary ?? "", first)
          : snippetAround(quotes.join(" "), first);
    hits.push({ id: n.id, score, field, snippet });
  }
  return hits.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, limit);
}

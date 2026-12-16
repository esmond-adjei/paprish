import type { GraphIndex } from "@/lib/graph";
import type { Node, NodeType } from "@/types/papergraph";

export interface BriefPart {
  text: string;
  /** The topic it comes from, shown on the map while it is heard. */
  id: string;
}

// Group labels such as "Method: the Transformer" name their section; the brief says it already.
const SECTION = /^(method|methods|results?|claims?|limits?|limitations?|question|gist)\s*:\s*/i;

const usable = (n: Node) => !n.synthetic && n.verification?.status !== "failed";
const sentence = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
const said = (n: Node) => {
  const label = n.label.replace(SECTION, "");
  const head = label.charAt(0).toUpperCase() + label.slice(1);
  return n.summary ? `${sentence(head)} ${sentence(n.summary)}` : sentence(head);
};

function byline(authors: string[] | undefined, year: number | null | undefined) {
  const first = authors?.[0];
  const who = !first
    ? ""
    : authors.length === 1
      ? ` by ${first}`
      : authors.length === 2
        ? ` by ${first} and ${authors[1]}`
        : ` by ${first} and colleagues`;
  return `${who}${year ? `, ${year}` : ""}`;
}

/** A few minutes on the paper, read from the map's own topics: no model, so nothing new is said. */
export function briefOf(index: GraphIndex): BriefPart[] {
  const { graph } = index;
  const top = (type: NodeType, count: number) =>
    graph.nodes
      .filter((n) => n.type === type && usable(n))
      .sort((a, b) => b.importance - a.importance)
      .slice(0, count);
  const parts: BriefPart[] = [
    {
      text: sentence(`${graph.paper.title}${byline(graph.paper.authors, graph.paper.year)}`),
      id: graph.root_id,
    },
  ];
  const add = (lead: string, nodes: Node[]) =>
    nodes.forEach((n, i) => {
      parts.push({ text: i === 0 && lead ? `${lead} ${said(n)}` : said(n), id: n.id });
    });
  add("Summary.", top("gist", 1));
  add("The question.", top("question", 1));
  add("The method.", top("method", 2));
  add("The results.", top("result", 3));
  add("The claims.", top("claim", 2));
  add("The limits.", top("limitation", 2));
  return parts;
}

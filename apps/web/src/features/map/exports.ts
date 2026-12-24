import { safeName } from "@/lib/download";
import { EDGE_LABEL, type GraphIndex, TYPE_LABEL } from "@/lib/graph";
import type { Metric, Node } from "@/types/papergraph";

const pageOf = (n: Node) => n.spans?.[0]?.page;
const failed = (n: Node) => n.verification?.status === "failed";
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

function byline(index: GraphIndex) {
  const p = index.graph.paper;
  const bits = [
    p.authors?.length ? p.authors.join(", ") : null,
    p.year ? String(p.year) : null,
    p.venue ?? null,
  ].filter(Boolean);
  const ids = [p.arxiv_id ? `arXiv: ${p.arxiv_id}` : null, p.doi ? `DOI: ${p.doi}` : null].filter(
    Boolean,
  );
  return [bits.join(" · "), ids.join(" · ")].filter(Boolean);
}

function metricText(m: Metric) {
  const value = `${m.value}${m.unit ? ` ${m.unit}` : ""}`;
  const on = m.dataset ? ` on ${m.dataset}` : "";
  const against =
    m.baseline_value != null
      ? ` (against ${m.baseline_value}${m.baseline_name ? `, ${m.baseline_name}` : ""})`
      : "";
  return `${m.name}: ${value}${on}${against}`;
}

/** Topics in reading order: depth first down the map's own tree. */
function walk(index: GraphIndex, visit: (n: Node, depth: number) => void) {
  const seen = new Set<string>();
  const go = (id: string, depth: number) => {
    if (seen.has(id)) return;
    seen.add(id);
    const n = index.byId.get(id);
    if (!n) return;
    visit(n, depth);
    for (const c of index.children.get(id) ?? []) go(c, depth + 1);
  };
  go(index.graph.root_id, 0);
}

function relations(index: GraphIndex) {
  return index.graph.edges.filter(
    (e) => e.type !== "contains" && index.byId.has(e.source) && index.byId.has(e.target),
  );
}

/** The map as a nested outline, with pages, numbers and the links across branches. */
export function markdownOf(index: GraphIndex): string {
  const { graph } = index;
  const out = [`# ${graph.paper.title}`, "", ...byline(index).map((l) => `${l}  `), ""];
  walk(index, (n, depth) => {
    if (depth === 0) {
      out.push(`**${oneLine(n.label)}**${n.summary ? ` ${oneLine(n.summary)}` : ""}`, "");
      return;
    }
    const pad = "  ".repeat(depth - 1);
    const page = pageOf(n);
    const tags = [
      n.synthetic ? null : TYPE_LABEL[n.type],
      page ? `p. ${page}` : null,
      failed(n) ? "not found in the paper" : null,
    ].filter(Boolean);
    const summary = n.summary ? ` — ${oneLine(n.summary)}` : "";
    out.push(
      `${pad}- **${oneLine(n.label)}**${tags.length ? ` _(${tags.join(", ")})_` : ""}${summary}`,
    );
    for (const m of n.metrics ?? []) out.push(`${pad}  - ${metricText(m)}`);
  });
  const links = relations(index);
  if (links.length) {
    out.push("", "## Links across the map", "");
    for (const e of links) {
      const a = index.byId.get(e.source)?.label ?? e.source;
      const b = index.byId.get(e.target)?.label ?? e.target;
      const why = e.rationale ? `: ${oneLine(e.rationale)}` : "";
      out.push(`- ${oneLine(a)} — ${EDGE_LABEL[e.type][0].toLowerCase()} → ${oneLine(b)}${why}`);
    }
  }
  return `${out.join("\n")}\n`;
}

export const jsonOf = (index: GraphIndex) => `${JSON.stringify(index.graph, null, 2)}\n`;

const yaml = (v: string) => JSON.stringify(v);

interface ZipFile {
  name: string;
  data: string;
}

export async function zipOf(files: ZipFile[]): Promise<Blob> {
  const { strToU8, zipSync } = await import("fflate");
  const zip = zipSync(Object.fromEntries(files.map((f) => [f.name, strToU8(f.data)])));
  return new Blob([zip as BlobPart], { type: "application/zip" });
}

/** One note per topic, linked as the map links them, inside a folder named after the paper. */
export function obsidianOf(index: GraphIndex): ZipFile[] {
  const { graph } = index;
  const title = safeName(graph.paper.title, 90);
  const names = new Map<string, string>();
  const taken = new Set([title.toLowerCase()]);
  walk(index, (n) => {
    if (n.id === graph.root_id) return names.set(n.id, title);
    const base = safeName(oneLine(n.label), 80);
    let name = base;
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base} ${i}`;
    taken.add(name.toLowerCase());
    names.set(n.id, name);
  });
  const link = (id: string) => (names.has(id) ? `[[${names.get(id)}]]` : null);
  const folderOf = (n: Node) =>
    n.id === graph.root_id ? "" : n.type === "prior_work" ? "References/" : "Topics/";
  const links = relations(index);
  const files: ZipFile[] = [];

  walk(index, (n) => {
    const page = pageOf(n);
    const front = [
      "---",
      `type: ${yaml(n.id === graph.root_id ? "paper" : TYPE_LABEL[n.type].toLowerCase())}`,
      `importance: ${Math.round(n.importance * 100) / 100}`,
      ...(page ? [`page: ${page}`] : []),
      ...(n.verification?.status ? [`verified: ${yaml(n.verification.status)}`] : []),
      ...(n.id === graph.root_id
        ? [
            ...(graph.paper.authors?.length
              ? [`authors: [${graph.paper.authors.map(yaml).join(", ")}]`]
              : []),
            ...(graph.paper.year ? [`year: ${graph.paper.year}`] : []),
            ...(graph.paper.arxiv_id ? [`arxiv: ${yaml(graph.paper.arxiv_id)}`] : []),
            ...(graph.paper.doi ? [`doi: ${yaml(graph.paper.doi)}`] : []),
          ]
        : [`paper: ${yaml(`[[${title}]]`)}`]),
      "tags: [paprish]",
      "---",
      "",
    ];
    const body: string[] = [
      `# ${oneLine(n.id === graph.root_id ? graph.paper.title : n.label)}`,
      "",
    ];
    if (n.id === graph.root_id) body.push(...byline(index), "");
    if (n.summary) body.push(oneLine(n.summary), "");
    const ref = n.reference;
    if (ref) {
      const cite = [ref.authors_display, ref.year, ref.title, ref.venue].filter(Boolean).join(". ");
      if (cite) body.push(`${cite}.`, "");
      const where = ref.doi
        ? `https://doi.org/${ref.doi}`
        : ref.arxiv_id
          ? `https://arxiv.org/abs/${ref.arxiv_id}`
          : ref.url;
      if (where) body.push(where, "");
    }
    if (n.metrics?.length)
      body.push("## Numbers", "", ...n.metrics.map((m) => `- ${metricText(m)}`), "");
    if (n.spans?.length) {
      body.push("## In the paper", "");
      for (const s of n.spans) body.push(`> ${oneLine(s.quote)}`, `> — p. ${s.page}`, "");
    }
    const parent = index.parent.get(n.id);
    const kids = (index.children.get(n.id) ?? []).map(link).filter(Boolean);
    if (n.id === graph.root_id) {
      if (kids.length) body.push("## Branches", "");
      const outline: string[] = [];
      walk(index, (m, depth) => {
        if (depth > 0) outline.push(`${"  ".repeat(depth - 1)}- ${link(m.id)}`);
      });
      body.push(...outline, "");
    } else {
      if (parent && link(parent)) body.push(`Part of ${link(parent)}`, "");
      if (kids.length) body.push("## Inside", "", ...kids.map((k) => `- ${k}`), "");
    }
    const mine = links.filter((e) => e.source === n.id || e.target === n.id);
    if (mine.length) {
      body.push("## Links", "");
      for (const e of mine) {
        const out = e.source === n.id;
        const other = link(out ? e.target : e.source);
        const verb = EDGE_LABEL[e.type][out ? 0 : 1];
        body.push(`- ${verb} ${other}${e.rationale ? `: ${oneLine(e.rationale)}` : ""}`);
      }
      body.push("");
    }
    files.push({
      name: `${title}/${folderOf(n)}${names.get(n.id)}.md`,
      data: [...front, ...body].join("\n"),
    });
  });
  return files;
}

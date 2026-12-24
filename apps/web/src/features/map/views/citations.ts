import { type Wrapped, wrapLines } from "@/features/map/canvas/engine/text";
import { type GraphIndex, isFailed } from "@/lib/graph";
import type { EdgeType, Node } from "@/types/papergraph";
import { measureNode } from "./mind/style";
import { bounds, type Laid, LIFT, type Note, type Placed } from "./types";

const TIES: ReadonlySet<EdgeType> = new Set(["builds_on", "departs_from", "compared_with"]);
const LABEL_W = 190;
const CAPTION = 18;
const GAP = 14;
const LANE_PAD = 22;
const PER_ROW = 6;
export const OTHER_LANE = "Other work";
export const UNDATED = "Undated";

const authorsOf = (n: Node) => {
  const r = n.reference;
  if (!r) return "";
  const all = r.authors ?? [];
  const who = r.authors_display ?? (all.length > 1 ? `${all[0]} et al.` : all[0]);
  return who ?? "";
};

/** Prior work in theme lanes along a time axis, under the paper's own contributions. */
export function layoutCitations(index: GraphIndex, opts: { hideFailed: boolean }): Laid {
  const keep = (n: Node) => !(opts.hideFailed && isFailed(n));
  const priors = index.graph.nodes.filter(
    (n) => n.type === "prior_work" && !n.synthetic && n.reference && keep(n),
  );
  const priorIds = new Set(priors.map((n) => n.id));
  const tied = new Set(
    index.graph.edges
      .filter((e) => TIES.has(e.type) && priorIds.has(e.target))
      .map((e) => e.source),
  );
  const own = index.graph.nodes
    .filter((n) => n.type !== "prior_work" && keep(n) && (n.contribution || tied.has(n.id)))
    .sort((a, b) => b.importance - a.importance);

  const yearOf = (n: Node) => n.reference?.year ?? null;
  const years = [...new Set(priors.map(yearOf))].sort((a, b) =>
    a === null ? 1 : b === null ? -1 : a - b,
  );
  const laneOf = (n: Node) => n.reference?.theme?.trim() || OTHER_LANE;
  const sizeOfLane = new Map<string, number>();
  for (const n of priors) sizeOfLane.set(laneOf(n), (sizeOfLane.get(laneOf(n)) ?? 0) + 1);
  const lanes = [...sizeOfLane.keys()].sort((a, b) =>
    a === OTHER_LANE
      ? 1
      : b === OTHER_LANE
        ? -1
        : (sizeOfLane.get(b) ?? 0) - (sizeOfLane.get(a) ?? 0) || a.localeCompare(b),
  );

  const placed = new Map<string, Placed>();
  const lines = new Map<string, Wrapped>();
  const notes: Note[] = [];
  const rules: [number, number, number, number][] = [];
  const boxes = new Map(
    [...own, ...priors].map((n) => [n.id, measureNode(n.label, "main", n.contribution)]),
  );
  const colW = Math.max(160, ...[...boxes.values()].map((b) => b.w)) + 36;
  const left = LABEL_W;
  const gridW = Math.max(years.length, 3) * colW;
  // The paper's own topics float on a raised plane above the work it cites.
  const put = (n: Node, x: number, y: number) => {
    const b = boxes.get(n.id);
    if (!b) return;
    placed.set(n.id, {
      id: n.id,
      x,
      y,
      w: b.w,
      h: b.h,
      role: "main",
      side: 1,
      depth: 1,
      z: n.type === "prior_work" ? 0 : LIFT.citations,
      parent: null,
      branch: n.id,
      kids: 0,
      hiddenChildren: 0,
    });
    lines.set(n.id, b);
  };
  const laneName = (key: string, text: string, y: number, z = 0) => {
    const name = wrapLines(text, "sansMedium", 14, LABEL_W - 24, 3);
    notes.push({
      z,
      key,
      text: name.lines.join("\n"),
      cut: name.cut,
      x: 0,
      y,
      size: 14,
      font: "sansMedium",
      tone: "ink",
      anchorX: "left",
    });
  };

  let y = 0;
  const paperYear = index.graph.paper.year;
  laneName("lane:paper", paperYear ? `This paper, ${paperYear}` : "This paper", y, LIFT.citations);
  for (let r = 0; r < own.length; r += PER_ROW) {
    const row = own.slice(r, r + PER_ROW);
    row.forEach((n, i) => {
      put(n, left + i * colW, y);
    });
    y += Math.max(...row.map((n) => boxes.get(n.id)?.h ?? 0)) + GAP;
  }
  y += own.length ? 34 : 48;

  rules.push([0, y - 24, left + Math.max(gridW, PER_ROW * colW), y - 24]);
  years.forEach((yr, c) => {
    notes.push({
      key: `year:${yr ?? "none"}`,
      text: yr === null ? UNDATED : String(yr),
      x: left + c * colW,
      y,
      size: 13,
      font: "sans",
      tone: "muted",
      anchorX: "left",
    });
  });
  y += 30;

  if (!priors.length)
    notes.push({
      key: "empty",
      text: "No prior work was found in this paper's map.",
      x: left,
      y,
      size: 14,
      font: "sans",
      tone: "muted",
      anchorX: "left",
    });
  for (const lane of lanes) {
    const top = y + LANE_PAD / 2;
    laneName(`lane:${lane}`, lane, top);
    let deepest = top;
    years.forEach((yr, c) => {
      let cy = top;
      for (const n of priors.filter((p) => laneOf(p) === lane && yearOf(p) === yr)) {
        notes.push({
          key: `by:${n.id}`,
          text: authorsOf(n),
          x: left + c * colW,
          y: cy,
          size: 12,
          font: "sans",
          tone: "muted",
          anchorX: "left",
        });
        put(n, left + c * colW, cy + CAPTION);
        cy += CAPTION + (boxes.get(n.id)?.h ?? 0) + GAP;
      }
      deepest = Math.max(deepest, cy);
    });
    y = deepest + LANE_PAD / 2;
    rules.push([0, y, left + gridW, y]);
  }

  const pivot = own[0]?.id ?? priors[0]?.id ?? index.graph.root_id;
  return {
    layout: {
      view: "citations",
      pivot,
      placed,
      links: [],
      ...bounds(placed.values(), notes),
      vertical: true,
      elbow: false,
      relations: "all",
      notes,
      rules,
    },
    lines,
  };
}

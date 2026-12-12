import { describe, expect, it } from "vitest";
import { indexGraph } from "@/lib/graph";
import { sample } from "@/lib/sample";
import { COLUMNS, layoutArgument } from "@/views/argument";
import { layoutCitations } from "@/views/citations";
import { closedAtDepth, layoutLayers } from "@/views/layers";
import type { Placed } from "@/views/types";

const index = indexGraph(sample);
const overlap = (a: Placed, b: Placed) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const noOverlaps = (placed: Map<string, Placed>) => {
  const list = [...placed.values()];
  return list.every((a, i) => list.slice(i + 1).every((b) => !overlap(a, b)));
};

describe("depth layers", () => {
  it("lists the whole tree in reading order, indented by depth", () => {
    const { layout } = layoutLayers(index, {
      collapsed: new Set(),
      hideFailed: false,
      quotes: false,
    });
    expect(layout.placed.size).toBe(sample.nodes.length);
    const rows = [...layout.placed.values()];
    expect(rows.every((r, i) => i === 0 || r.y > (rows[i - 1]?.y ?? 0))).toBe(true);
    expect(rows.every((r) => r.x === r.depth * 34)).toBe(true);
    expect(layout.elbow).toBe(true);
  });

  it("opens to a depth and can add every source sentence", () => {
    const closed = closedAtDepth(index, 1);
    const top = layoutLayers(index, { collapsed: closed, hideFailed: false, quotes: false }).layout;
    expect([...top.placed.values()].every((p) => p.depth <= 1)).toBe(true);
    expect([...top.placed.values()].some((p) => p.hiddenChildren > 0)).toBe(true);
    const all = layoutLayers(index, {
      collapsed: new Set(),
      hideFailed: false,
      quotes: true,
    }).layout;
    const quoted = sample.nodes.filter((n) => n.spans?.length).length;
    expect(all.notes).toHaveLength(quoted);
    expect(noOverlaps(all.placed)).toBe(true);
  });
});

describe("argument graph", () => {
  it("puts each topic in its column, evidence left of the thesis, with every relation drawn", () => {
    const { layout } = layoutArgument(index, { hideFailed: false });
    const x = (type: string) =>
      [...layout.placed.values()]
        .filter((p) => index.byId.get(p.id)?.type === type)
        .map((p) => p.x + p.w / 2);
    expect(Math.max(...x("result"))).toBeLessThan(Math.min(...x("method")));
    expect(Math.max(...x("claim"))).toBeLessThan(Math.min(...x("gist")));
    expect(layout.placed.has(sample.root_id)).toBe(true);
    expect(layout.relations).toBe("all");
    expect(layout.notes.map((n) => n.text)).toEqual(COLUMNS.map((c) => c.title));
    expect(noOverlaps(layout.placed)).toBe(true);
  });
});

describe("citation context", () => {
  it("lays prior work out by year within theme lanes, under the paper's contributions", () => {
    const { layout } = layoutCitations(index, { hideFailed: false });
    const priors = sample.nodes.filter((n) => n.type === "prior_work" && !n.synthetic);
    for (const n of priors) expect(layout.placed.has(n.id)).toBe(true);
    const yearX = new Map<number, number>();
    for (const n of priors) {
      const year = n.reference?.year;
      const x = layout.placed.get(n.id)?.x;
      if (year == null || x === undefined) continue;
      expect(yearX.get(year) ?? x).toBe(x);
      yearX.set(year, x);
    }
    const years = [...yearX.keys()].sort();
    expect(years.map((y) => yearX.get(y))).toEqual([...yearX.values()].sort((a, b) => a - b));
    const own = sample.nodes.filter((n) => n.contribution);
    const lowestOwn = Math.max(...own.map((n) => layout.placed.get(n.id)?.y ?? 0));
    const highestPrior = Math.min(...priors.map((n) => layout.placed.get(n.id)?.y ?? 0));
    expect(lowestOwn).toBeLessThan(highestPrior);
    expect(layout.notes.some((n) => n.text.startsWith("This paper"))).toBe(true);
    expect(noOverlaps(layout.placed)).toBe(true);
  });
});

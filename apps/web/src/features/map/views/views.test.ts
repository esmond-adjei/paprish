import { describe, expect, it } from "vitest";
import { sample } from "@/features/map/demo/sample";
import { COLUMNS, layoutArgument } from "@/features/map/views/argument";
import { layoutCitations } from "@/features/map/views/citations";
import { closedAtDepth, layoutLayers } from "@/features/map/views/layers";
import { LEVEL_NAMES, layoutStack, SOURCES } from "@/features/map/views/stack";
import { LIFT, type Placed } from "@/features/map/views/types";
import { indexGraph } from "@/lib/graph";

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
    const order = ["method", "result", "claim", "gist"].filter((t) => x(t).length);
    for (let i = 1; i < order.length; i++)
      expect(Math.max(...x(order[i - 1] as string))).toBeLessThan(
        Math.min(...x(order[i] as string)),
      );
    expect(order.length).toBeGreaterThanOrEqual(3);
    expect(layout.placed.has(sample.root_id)).toBe(true);
    expect(layout.relations).toBe("all");
    const titles = COLUMNS.map((c) => c.title);
    const shown = layout.notes.map((n) => titles.indexOf(n.text));
    expect(shown).toEqual([...shown].sort((a, b) => a - b));
    expect(shown.length).toBeGreaterThanOrEqual(3);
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

describe("depth stack", () => {
  const { layout } = layoutStack(index, { hideFailed: false });
  const placed = [...layout.placed.values()];

  it("puts each depth on its own floor, the main claim on top and source sentences at the bottom", () => {
    expect(layout.placed.size).toBe(sample.nodes.length);
    for (const p of placed) expect(p.z).toBe(-p.depth * LIFT.stack);
    const deepest = Math.max(...placed.map((p) => p.depth));
    const floors = layout.planes ?? [];
    expect(floors).toHaveLength(deepest + 2);
    expect(floors[0]?.z).toBeCloseTo(0);
    expect(floors.at(-1)?.z).toBe(-(deepest + 1) * LIFT.stack);
    const labels = layout.notes.filter((n) => n.key.startsWith("floor:")).map((n) => n.text);
    expect(labels[0]).toBe(LEVEL_NAMES[0]);
    expect(labels.at(-1)).toBe(SOURCES);
    expect(layout.notes.filter((n) => n.key.startsWith("source:")).length).toBeGreaterThan(20);
  });

  it("links every child one floor below its parent, and no two topics on a floor overlap", () => {
    for (const [a, b] of layout.links) {
      const pa = layout.placed.get(a);
      const pb = layout.placed.get(b);
      expect((pa?.depth ?? 0) + 1).toBe(pb?.depth);
    }
    for (let d = 0; d <= Math.max(...placed.map((p) => p.depth)); d++)
      expect(noOverlaps(new Map(placed.filter((p) => p.depth === d).map((p) => [p.id, p])))).toBe(
        true,
      );
  });

  it("keeps every topic inside its floor", () => {
    for (const p of placed) {
      const f = layout.planes?.find((pl) => pl.z === p.z);
      expect(f).toBeDefined();
      if (!f) continue;
      expect(p.x).toBeGreaterThanOrEqual(f.x);
      expect(p.x + p.w).toBeLessThanOrEqual(f.x + f.w);
      expect(p.y).toBeGreaterThanOrEqual(f.y);
      expect(p.y + p.h).toBeLessThanOrEqual(f.y + f.h);
    }
  });
});

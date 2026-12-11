import { describe, expect, it } from "vitest";
import { indexGraph } from "@/lib/graph";
import { syntheticGraph } from "@/lib/synthetic";
import { defaultCollapsed, layoutMind, mindChildren, mindPivot } from "@/views/mind/layout";
import { importanceOrder, step } from "@/views/mind/navigate";
import { sample } from "./helpers";

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("mind map layout", () => {
  const index = indexGraph(sample());

  it("centres the question and borrows the gist's branches, without prior work", () => {
    expect(mindPivot(index)).toBe("q1");
    expect(mindChildren(index, "q1", { hideFailed: true })).toEqual(["a1", "m1", "r1", "l1", "k1"]);
  });

  it("opens two layers and collapses deeper subtrees with a count", () => {
    const collapsed = defaultCollapsed(index);
    expect([...collapsed]).toEqual(["m2"]);
    const layout = layoutMind(index, { collapsed, hideFailed: true });
    expect(layout.placed.has("c3")).toBe(false);
    expect(layout.placed.get("m2")?.hiddenChildren).toBe(1);
    expect(layout.placed.has("g0")).toBe(false);
    expect(layout.placed.has("pw1")).toBe(false);
    expect(layout.placed.size).toBe(1 + 5 + 22);
  });

  it("expanding a node reveals its children", () => {
    const layout = layoutMind(index, { collapsed: new Set(), hideFailed: true });
    expect(layout.placed.get("c3")?.parent).toBe("m2");
  });

  it("puts branches on both sides, balanced, with the pivot at the centre", () => {
    const layout = layoutMind(index, { collapsed: defaultCollapsed(index), hideFailed: true });
    const pivot = layout.placed.get("q1");
    expect(pivot?.x).toBe(0);
    const sides = ["a1", "m1", "r1", "l1", "k1"].map((b) => layout.placed.get(b)?.side);
    expect(sides).toContain(-1);
    expect(sides).toContain(1);
    for (const p of layout.placed.values()) {
      if (p.side !== 0) expect(Math.sign(p.x)).toBe(p.side);
    }
  });

  it("never overlaps cards, even at 2,000 nodes", () => {
    for (const g of [sample(), syntheticGraph(2000, 7)]) {
      const idx = indexGraph(g);
      const layout = layoutMind(idx, { collapsed: new Set(), hideFailed: false });
      const list = [...layout.placed.values()].sort((a, b) => a.x - b.x || a.y - b.y);
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length && (list[j]?.x ?? 0) < (list[i]?.x ?? 0) + 1; j++) {
          expect(
            overlaps(list[i] as never, list[j] as never),
            `${list[i]?.id} / ${list[j]?.id}`,
          ).toBe(false);
        }
      }
    }
  });

  it("lays out 2,000 nodes well inside the 500 ms worker budget", () => {
    const idx = indexGraph(syntheticGraph(2000, 3));
    const t = performance.now();
    layoutMind(idx, { collapsed: new Set(), hideFailed: false });
    expect(performance.now() - t).toBeLessThan(100);
  });

  it("hides failed nodes when asked", () => {
    const g = sample();
    const target = g.nodes.find((n) => n.id === "r4");
    if (target?.verification) target.verification.status = "failed";
    const idx = indexGraph(g);
    expect(layoutMind(idx, { collapsed: new Set(), hideFailed: true }).placed.has("r4")).toBe(
      false,
    );
    expect(layoutMind(idx, { collapsed: new Set(), hideFailed: false }).placed.has("r4")).toBe(
      true,
    );
  });
});

describe("keyboard navigation", () => {
  const index = indexGraph(sample());
  const layout = layoutMind(index, { collapsed: defaultCollapsed(index), hideFailed: true });

  it("moves outward from the pivot and back", () => {
    const pivot = layout.placed.get("q1");
    if (!pivot) throw new Error("no pivot");
    const right = step(index, layout, "q1", "right");
    const left = step(index, layout, "q1", "left");
    expect(layout.placed.get(right ?? "")?.side).toBe(1);
    expect(layout.placed.get(left ?? "")?.side).toBe(-1);
    expect(step(index, layout, right ?? "", "left")).toBe("q1");
  });

  it("moves between siblings vertically", () => {
    const kids = layout.links.filter(([a]) => a === "r1").map(([, b]) => b);
    expect(kids.length).toBeGreaterThan(1);
    expect(step(index, layout, kids[0] ?? "", "down")).toBe(kids[1]);
    expect(step(index, layout, kids[1] ?? "", "up")).toBe(kids[0]);
  });

  it("orders Tab by importance", () => {
    const order = importanceOrder(index, layout);
    expect(order).toHaveLength(layout.placed.size);
    const imp = order.map((id) => index.byId.get(id)?.importance ?? 0);
    expect([...imp].sort((a, b) => b - a)).toEqual(imp);
  });
});

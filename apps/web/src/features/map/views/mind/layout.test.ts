import { describe, expect, it } from "vitest";
import { syntheticGraph } from "@/features/map/demo/synthetic";
import {
  branchSides,
  defaultCollapsed,
  mindChildren,
  mindPivot,
} from "@/features/map/views/mind/layout";
import { importanceOrder, step } from "@/features/map/views/mind/navigate";
import { measureNode, ROLES } from "@/features/map/views/mind/style";
import { indexGraph } from "@/lib/graph";
import { sample } from "@/testing/fixtures";
import { mind } from "../../testing";

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const MAIN = ["q1", "a1", "m1", "r1", "l1", "k1"];

describe("mind map layout", () => {
  const index = indexGraph(sample());

  it("centres the main claim, with its branches and without prior work", () => {
    expect(mindPivot(index)).toBe("g0");
    expect(mindChildren(index, "g0", { hideFailed: true })).toEqual(MAIN);
  });

  it("opens on the centre and its branches, each closed with a count of what is inside", () => {
    const collapsed = defaultCollapsed(index);
    expect([...collapsed].sort()).toEqual(["a1", "k1", "l1", "m1", "p0", "r1"]);
    const layout = mind(index, collapsed);
    expect(layout.placed.size).toBe(1 + MAIN.length);
    expect(layout.placed.get("r1")?.hiddenChildren).toBe(7);
    expect(layout.placed.get("m1")?.hiddenChildren).toBe(6);
    expect(layout.placed.get("q1")?.hiddenChildren).toBe(0);
  });

  it("sizes each node to its text, by role", () => {
    const layout = mind(index, new Set());
    const g0 = layout.placed.get("g0");
    const k1 = layout.placed.get("k1");
    const d1 = layout.placed.get("d1");
    expect(g0?.role).toBe("central");
    expect(k1?.role).toBe("main");
    expect(d1?.role).toBe("sub");
    expect(k1?.w).toBe(measureNode("Key terms", "main").w);
    expect(k1?.w).toBeLessThan(ROLES.main.maxWidth);
    expect(d1?.branch).toBe("k1");
  });

  it("keeps each branch on its side whether it is open or closed", () => {
    const closed = mind(index, defaultCollapsed(index));
    const open = mind(index, new Set());
    const sides = branchSides(index, true);
    for (const b of MAIN) {
      expect(closed.placed.get(b)?.side).toBe(sides.get(b));
      expect(open.placed.get(b)?.side).toBe(sides.get(b));
    }
    expect(new Set(sides.values())).toEqual(new Set([-1, 1]));
  });

  it("grows children outward from their parent, and never overlaps a topic", () => {
    for (const g of [sample(), syntheticGraph(2000, 7)]) {
      const idx = indexGraph(g);
      const layout = mind(idx, new Set(), false);
      for (const p of layout.placed.values()) {
        const parent = p.parent ? layout.placed.get(p.parent) : undefined;
        if (!parent) continue;
        if (p.side === 1) expect(p.x).toBeGreaterThan(parent.x + parent.w);
        else expect(p.x + p.w).toBeLessThan(parent.x);
      }
      const list = [...layout.placed.values()].sort((a, b) => a.x - b.x);
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        if (!a) continue;
        for (let j = i + 1; j < list.length; j++) {
          const b = list[j];
          if (!b || b.x >= a.x + a.w) break;
          expect(overlaps(a, b), `${a.id} / ${b.id}`).toBe(false);
        }
      }
    }
  });

  it("lays out 2,000 nodes well inside the worker budget", () => {
    const idx = indexGraph(syntheticGraph(2000, 3));
    const layout = mind(idx, new Set(), false);
    const t = performance.now();
    mind(idx, new Set(), false);
    expect(performance.now() - t).toBeLessThan(150);
    expect(layout.placed.size).toBeGreaterThan(1900);
  });

  it("hides failed nodes when asked", () => {
    const g = sample();
    const target = g.nodes.find((n) => n.id === "r4");
    if (target?.verification) target.verification.status = "failed";
    const idx = indexGraph(g);
    expect(mind(idx, new Set(), true).placed.has("r4")).toBe(false);
    expect(mind(idx, new Set(), false).placed.has("r4")).toBe(true);
  });
});

describe("keyboard navigation", () => {
  const index = indexGraph(sample());
  const layout = mind(index, new Set(["a1", "m1", "l1", "k1"]));

  it("moves outward from the centre and back", () => {
    const right = step(index, layout, "g0", "right");
    const left = step(index, layout, "g0", "left");
    expect(layout.placed.get(right ?? "")?.side).toBe(1);
    expect(layout.placed.get(left ?? "")?.side).toBe(-1);
    expect(step(index, layout, right ?? "", "left")).toBe("g0");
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

describe("arrow keys follow the map's shape", () => {
  const index = indexGraph(sample());
  const layout = mind(index, new Set(["a1", "m1", "l1", "k1"]));

  it("goes back toward the centre from either side", () => {
    for (const b of ["q1", "a1", "m1", "r1", "l1", "k1"]) {
      const side = layout.placed.get(b)?.side;
      expect(step(index, layout, b, side === 1 ? "left" : "right")).toBe("g0");
    }
  });

  it("goes outward to the child nearest in line, and nowhere from a leaf", () => {
    const sideR1 = layout.placed.get("r1")?.side === 1 ? "right" : "left";
    const kid = step(index, layout, "r1", sideR1);
    expect(layout.placed.get(kid ?? "")?.parent).toBe("r1");
    expect(step(index, layout, "r2", sideR1)).toBeNull();
  });
});

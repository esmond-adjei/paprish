import { describe, expect, it } from "vitest";
import { declutter } from "@/canvas/declutter";
import { truncate } from "@/canvas/engine/text";
import type { Palette } from "@/canvas/palette";
import { PickIndex } from "@/canvas/picking";
import { buildScene } from "@/canvas/scene";
import { indexGraph } from "@/lib/graph";
import { syntheticGraph } from "@/lib/synthetic";
import { defaultCollapsed, layoutMind } from "@/views/mind/layout";
import { sample } from "./helpers";

const palette = Object.fromEntries(
  [
    "page",
    "surface",
    "subtle",
    "hover",
    "line",
    "lineStrong",
    "icon",
    "muted",
    "body",
    "emphasis",
    "ink",
    "accent",
    "accentPale",
    "onAccent",
  ].map((k) => [k, k]),
) as unknown as Palette;

const index = indexGraph(sample());
const layout = layoutMind(index, { collapsed: defaultCollapsed(index), hideFailed: true });
const scene = (selected: string[], hovered: string | null = null) =>
  buildScene({ index, layout, palette, selected, hovered });
const visual = (s: ReturnType<typeof scene>, id: string) => s.nodes.find((n) => n.id === id);

describe("scene", () => {
  it("draws every placed node at full strength with no selection", () => {
    const s = scene([]);
    expect(s.nodes).toHaveLength(layout.placed.size);
    expect(s.nodes.every((n) => n.alpha === 1)).toBe(true);
    expect(s.edges.every((e) => e.tree)).toBe(true);
  });

  it("encodes type and status without relying on colour alone", () => {
    const s = scene([]);
    expect(visual(s, "q1")?.fill).toBe("accentPale");
    expect(visual(s, "r2")?.topRulePx).toBe(3);
    expect(visual(s, "r4")?.dashed).toBe(true);
    expect(visual(s, "r2")?.dashed).toBe(false);
    expect(visual(s, "r2")?.contribution).toBe(true);
    expect(visual(s, "a1")?.group).toBe(true);
  });

  it("focuses a selection: accent fill, neighbours outlined, others dimmed, path to pivot lit", () => {
    const s = scene(["r2"]);
    expect(visual(s, "r2")).toMatchObject({ fill: "accent", text: "onAccent", alpha: 1 });
    expect(visual(s, "r1")?.stroke).toBe("accent");
    expect(visual(s, "r1")?.alpha).toBe(1);
    expect(visual(s, "q1")?.alpha).toBe(1);
    expect(visual(s, "k1")?.alpha).toBe(0.3);
    expect(s.edges.find((e) => e.key === "t:q1>r1")?.color).toBe("accent");
    expect(s.edges.some((e) => !e.tree)).toBe(true);
  });

  it("shows hover only on unselected nodes", () => {
    expect(visual(scene([], "r3"), "r3")?.fill).toBe("hover");
    expect(visual(scene(["r3"], "r3"), "r3")?.fill).toBe("accent");
  });
});

describe("picking", () => {
  it("finds the card under a point and the nearest dot in far mode", () => {
    const pick = new PickIndex(layout.placed.values());
    const r2 = layout.placed.get("r2");
    if (!r2) throw new Error("r2 missing");
    expect(pick.hit(r2.x + 5, r2.y + 5)?.id).toBe("r2");
    expect(pick.hit(r2.x - 30, r2.y - 1000)).toBeNull();
    expect(pick.hit(r2.x + r2.w / 2 + 6, r2.y + r2.h / 2, 20)?.id).toBe("r2");
  });

  it("answers in well under 2 ms on 2,000 nodes", () => {
    const idx = indexGraph(syntheticGraph(2000, 5));
    const big = layoutMind(idx, { collapsed: new Set(), hideFailed: false });
    const pick = new PickIndex(big.placed.values());
    const t = performance.now();
    for (let i = 0; i < 1000; i++)
      pick.hit((i * 37) % 4000, ((i * 91) % 20000) - 10000, i % 2 ? 40 : 0);
    expect((performance.now() - t) / 1000).toBeLessThan(2);
  });
});

describe("card text", () => {
  it("keeps short text whole", () => {
    expect(truncate("Self-attention", "sans", 10, 200, 2)).toBe("Self-attention");
  });

  it("cuts at a word boundary and ends with an ellipsis", () => {
    const out = truncate(
      "Results: better translation, less training than any earlier model",
      "sansMedium",
      20,
      216,
      2,
    );
    expect(out.endsWith("…")).toBe(true);
    expect(out).not.toMatch(/[,\s]…$/);
    for (const word of out.replace("…", "").split(" ")) {
      expect("Results: better translation, less training than any earlier model").toContain(word);
    }
    const perLine = Math.floor(216 / (20 * 0.58));
    expect(out.length).toBeLessThanOrEqual(perLine * 2 + 1);
  });

  it("hard-cuts a single word longer than a line", () => {
    const out = truncate("Supercalifragilisticexpialidocious", "mono", 20, 100, 1);
    expect(out.length).toBeLessThanOrEqual(9);
    expect(out.endsWith("…")).toBe(true);
  });
});

describe("far-tier labels", () => {
  const label = (x: number, y: number, text: string) => ({
    key: text,
    font: "sansMedium" as const,
    text,
    size: 13,
    lineHeight: 1.2,
    maxWidth: 260,
    maxLines: 1,
    color: "ink",
    alpha: 1,
    x,
    y,
    screenConstant: true,
    letterSpacing: 0,
    anchorX: "center" as const,
    anchorY: "bottom" as const,
    nudge: [0, 9] as [number, number],
  });

  it("keeps the most important of two overlapping labels and both of two apart", () => {
    const kept = declutter(
      [
        { item: label(0, 0, "minor"), priority: 0.81, owner: "a" },
        { item: label(5, 2, "major"), priority: 0.95, owner: "b" },
        { item: label(0, 400, "far away"), priority: 0.85, owner: "c" },
      ],
      1,
    );
    expect(kept.map((k) => k.text)).toEqual(["major", "far away"]);
  });

  it("lets a label cover its own dot but not another node's", () => {
    const item = label(0, 0, "hello");
    const own = { x0: -5, y0: -15, x1: 5, y1: -5, owner: "a" };
    expect(declutter([{ item, priority: 1, owner: "a" }], 1, [own])).toHaveLength(1);
    expect(
      declutter([{ item, priority: 1, owner: "a" }], 1, [{ ...own, owner: "b" }]),
    ).toHaveLength(0);
  });
});

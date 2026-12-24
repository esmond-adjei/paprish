import { describe, expect, it } from "vitest";
import { declutter } from "@/features/map/canvas/declutter";
import { fadeEnd, type Item, wrapLines } from "@/features/map/canvas/engine/text";
import { PickIndex } from "@/features/map/canvas/picking";
import { buildScene } from "@/features/map/canvas/scene";
import { syntheticGraph } from "@/features/map/demo/synthetic";
import { defaultCollapsed } from "@/features/map/views/mind/layout";
import { indexGraph } from "@/lib/graph";
import { BRANCHES, type Palette } from "@/lib/palette";
import { sample } from "@/testing/fixtures";
import { mind, sizesFor } from "../testing";

const palette = {
  ...Object.fromEntries(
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
      "onBranch",
    ].map((k) => [k, k]),
  ),
  branch: Object.fromEntries(BRANCHES.map((b) => [b, { line: `${b}-line`, fill: `${b}-fill` }])),
} as unknown as Palette;

const index = indexGraph(sample());
const lines = sizesFor(index);
const open = mind(index, new Set(["a1", "m1", "l1", "k1"]));
const scene = (selected: string[], hovered: string | null = null, layout = open) =>
  buildScene({ index, layout, lines, palette, selected, hovered });
const visual = (s: ReturnType<typeof scene>, id: string) => s.nodes.find((n) => n.id === id);

describe("scene", () => {
  it("draws the centre as a filled box, branches in their colour, subtopics on an underline", () => {
    const s = scene([]);
    expect(s.nodes).toHaveLength(open.placed.size);
    expect(s.nodes.every((n) => n.alpha === 1)).toBe(true);
    expect(visual(s, "g0")).toMatchObject({ kind: "box", fill: "ink", text: "page" });
    expect(visual(s, "r1")).toMatchObject({ kind: "box", fill: "result-fill", text: "onBranch" });
    expect(visual(s, "m1")).toMatchObject({ kind: "box", fill: "method-fill" });
    expect(visual(s, "r2")).toMatchObject({
      kind: "underline",
      stroke: "result-line",
      fillAlpha: 0,
      text: "ink",
    });
  });

  it("colours a branch's lines with the branch, thick at the centre and thinner further out", () => {
    const s = scene([]);
    const trunk = s.ribbons.find((r) => r.key === "g0>r1");
    const twig = s.ribbons.find((r) => r.key === "r1>r2");
    expect(trunk?.color).toBe("result-line");
    expect(twig?.color).toBe("result-line");
    expect(trunk?.w0).toBeGreaterThan(twig?.w0 ?? 0);
    expect(s.relations).toEqual([]);
  });

  it("marks partial support and new contributions without relying on colour", () => {
    const s = scene([]);
    expect(visual(s, "r4")?.dashed).toBe(true);
    expect(visual(s, "r2")?.dashed).toBe(false);
    expect(visual(s, "r2")?.contribution).toBe(true);
  });

  it("badges closed branches with how much is inside", () => {
    const s = scene([], null, mind(index, defaultCollapsed(index)));
    expect(s.badges.find((b) => b.id === "r1")?.label).toBe("7");
    expect(s.badges.find((b) => b.id === "m1")?.label).toBe("6");
    expect(s.badges.some((b) => b.id === "q1" || b.id === "g0")).toBe(false);
  });

  it("offers a close badge on an open branch only while it is selected or hovered", () => {
    expect(scene([]).badges.some((b) => b.id === "r1")).toBe(false);
    expect(scene(["r1"]).badges.find((b) => b.id === "r1")?.label).toBe("−");
    expect(scene([], "r1").badges.find((b) => b.id === "r1")?.label).toBe("−");
  });

  it("focuses a selection: ring on it, its path and relations lit, the rest dimmed", () => {
    const s = scene(["r2"]);
    expect(visual(s, "r2")).toMatchObject({ ring: "selected", fill: "accentPale", fillAlpha: 1 });
    expect(visual(s, "r1")?.alpha).toBe(1);
    expect(visual(s, "g0")?.alpha).toBe(1);
    expect(visual(s, "k1")?.alpha).toBeLessThan(1);
    expect(visual(s, "r3")?.ring).toBe("none");
    expect(s.ribbons.find((r) => r.key === "r1>r2")?.alpha).toBe(1);
    expect(s.relations.length).toBeGreaterThan(0);
    expect(s.relations.every((r) => r.color === "accent")).toBe(true);
  });

  it("shows hover as a light fill on subtopics and a ring on boxes", () => {
    expect(visual(scene([], "r3"), "r3")).toMatchObject({ fill: "hover", fillAlpha: 1 });
    expect(visual(scene([], "r1"), "r1")?.ring).toBe("neighbour");
  });
});

describe("picking", () => {
  it("finds the topic under a point, and the nearest box within a radius when zoomed out", () => {
    const pick = new PickIndex(open.placed.values());
    const r2 = open.placed.get("r2");
    if (!r2) throw new Error("r2 missing");
    expect(pick.hit(r2.x + 5, r2.y + 5)?.id).toBe("r2");
    expect(pick.hit(r2.x - 30, r2.y - 5000)).toBeNull();
    expect(pick.hit(r2.x + r2.w + 6, r2.y + r2.h / 2, 20)?.id).toBe("r2");
  });

  it("answers in well under 2 ms on 2,000 nodes", () => {
    const idx = indexGraph(syntheticGraph(2000, 5));
    const big = mind(idx, new Set(), false);
    const pick = new PickIndex(big.placed.values());
    const t = performance.now();
    for (let i = 0; i < 1000; i++)
      pick.hit((i * 37) % 4000, ((i * 91) % 20000) - 10000, i % 2 ? 40 : 0);
    expect((performance.now() - t) / 1000).toBeLessThan(2);
  });
});

describe("topic text", () => {
  it("keeps short text whole", () => {
    expect(wrapLines("Self-attention", "sans", 14, 200, 2)).toEqual({
      lines: ["Self-attention"],
      cut: false,
    });
  });

  it("wraps at word boundaries and fills the last line of a cut text", () => {
    const text = "Results: better translation, less training than any earlier model ever reported";
    const { lines, cut } = wrapLines(text, "sansMedium", 16, 180, 2);
    expect(lines).toHaveLength(2);
    expect(cut).toBe(true);
    expect(text.startsWith(lines.join(" "))).toBe(true);
    expect(text.split(" ")).toContain(lines[0]?.split(" ").at(-1));
  });

  it("cuts a single word longer than a line", () => {
    const { lines, cut } = wrapLines("Supercalifragilisticexpialidocious", "sans", 20, 100, 2);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.length).toBeLessThanOrEqual(9);
    expect(cut).toBe(true);
  });

  it("fades the last letters of a cut text where they stood", () => {
    const item: Item = {
      key: "a",
      font: "sans",
      text: "First line\nsecond li",
      size: 10,
      lineHeight: 1.2,
      color: "#000",
      alpha: 1,
      x: 100,
      y: 0,
      screenConstant: false,
      letterSpacing: 0,
      anchorX: "center",
      anchorY: "top",
      align: "center",
      nudge: [0, 0],
      cut: true,
    };
    const [head, start, ...letters] = fadeEnd(item);
    expect([head?.text, start?.text, letters.map((l) => l.text).join("")]).toEqual([
      "First line",
      "secon",
      "d li",
    ]);
    expect(start?.y).toBe(12);
    expect(start?.x).toBeCloseTo(100 - (9 * 5.6) / 2);
    expect(letters[0]?.x).toBeCloseTo((start?.x ?? 0) + 5 * 5.6);
    expect(letters.every((l, i) => l.alpha < (letters[i - 1]?.alpha ?? 1))).toBe(true);
    expect(fadeEnd({ ...item, cut: false })).toEqual([{ ...item, cut: false }]);
  });
});

describe("overview labels", () => {
  const label = (x: number, y: number, text: string) => ({
    key: text,
    font: "sansMedium" as const,
    text,
    size: 13,
    lineHeight: 1.2,
    color: "ink",
    alpha: 1,
    x,
    y,
    screenConstant: true,
    letterSpacing: 0,
    anchorX: "center" as const,
    anchorY: "bottom" as const,
    align: "center" as const,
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

  it("lets a label cover its own node but not another", () => {
    const item = label(0, 0, "hello");
    const own = { x0: -5, y0: -15, x1: 5, y1: -5, owner: "a" };
    expect(declutter([{ item, priority: 1, owner: "a" }], 1, [own])).toHaveLength(1);
    expect(
      declutter([{ item, priority: 1, owner: "a" }], 1, [{ ...own, owner: "b" }]),
    ).toHaveLength(0);
  });
});

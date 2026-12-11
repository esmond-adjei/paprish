import { describe, expect, it } from "vitest";
import { NodeMesh } from "@/canvas/engine/nodes";
import type { NodeVisual } from "@/canvas/scene";

const visual = (i: number): NodeVisual => ({
  id: `n${i}`,
  rect: {
    id: `n${i}`,
    x: i,
    y: 0,
    w: 240,
    h: 104,
    side: 1,
    depth: 1,
    parent: null,
    hiddenChildren: 0,
  },
  fill: "#ffffff",
  stroke: "#d2d2d2",
  strokePx: 1,
  text: "#161616",
  textMuted: "#6b6b6b",
  alpha: 1,
  dashed: false,
  topRulePx: 0,
  contribution: false,
  group: false,
  selected: false,
  importance: 0.5,
  hasVisibleChildren: false,
});

describe("node mesh", () => {
  it("swaps in a fresh geometry when it outgrows its buffers, so three never caps the instance count", () => {
    const m = new NodeMesh();
    m.setStyles(Array.from({ length: 20 }, (_, i) => visual(i)));
    const small = m.mesh.geometry;
    const many = Array.from({ length: 1617 }, (_, i) => visual(i));
    m.setStyles(many);
    m.setRects(
      new Float32Array(many.flatMap((v) => [v.rect.x, v.rect.y, v.rect.w, v.rect.h])),
      many.length,
    );
    expect(m.mesh.geometry).not.toBe(small);
    expect(m.mesh.geometry.instanceCount).toBe(1617);
    expect(m.mesh.geometry.getAttribute("iRect").count).toBeGreaterThanOrEqual(1617);
    expect(m.mesh.geometry.getAttribute("iRect").getX(1616)).toBe(1616);
  });
});

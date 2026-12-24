import { describe, expect, it } from "vitest";
import { NodeMesh } from "@/features/map/canvas/engine/nodes";
import type { NodeVisual } from "@/features/map/canvas/scene";

const visual = (i: number): NodeVisual => ({
  id: `n${i}`,
  rect: {
    id: `n${i}`,
    x: i,
    y: 0,
    w: 180,
    h: 30,
    side: 1,
    depth: 2,
    parent: null,
    kids: 0,
    hiddenChildren: 0,
    role: "sub",
    branch: "b",
  },
  kind: "underline",
  fill: "#ffffff",
  fillAlpha: 0,
  stroke: "#2a9d8f",
  ring: "none",
  text: "#161616",
  farText: "#161616",
  alpha: 1,
  dashed: false,
  radius: 5,
  contribution: false,
  importance: 0.5,
  selected: false,
  cut: false,
  lines: [`Topic ${i}`],
  branchLine: "#2a9d8f",
});

describe("node mesh", () => {
  it("swaps in a fresh geometry when it outgrows its buffers, so three never caps the instance count", () => {
    const m = new NodeMesh();
    m.setStyles(
      Array.from({ length: 20 }, (_, i) => visual(i)),
      [],
    );
    const small = m.mesh.geometry;
    const many = Array.from({ length: 1617 }, (_, i) => visual(i));
    m.setStyles(many, []);
    m.setRects(
      new Float32Array(many.flatMap((v) => [v.rect.x, v.rect.y, v.rect.w, v.rect.h])),
      new Float32Array(many.length),
      many.length,
    );
    expect(m.mesh.geometry).not.toBe(small);
    expect(m.mesh.geometry.instanceCount).toBe(1617);
    expect(m.mesh.geometry.getAttribute("iRect").count).toBeGreaterThanOrEqual(1617);
    expect(m.mesh.geometry.getAttribute("iRect").getX(1616)).toBe(1616);
  });
});

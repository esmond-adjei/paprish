import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { blend, distForZoom, fitOrbit, pan, place, zoomForDist } from "@/features/map/canvas/orbit";

const W = 1200;
const H = 800;

describe("3D camera", () => {
  it("looking straight down, shows the ground at the same scale as the flat map", () => {
    const zoom = 0.75;
    const dist = distForZoom(zoom, H);
    expect(zoomForDist(dist, H)).toBeCloseTo(zoom);
    const cam = new PerspectiveCamera();
    place(cam, { tx: 100, ty: -50, tz: 0, yaw: 0, pitch: 0, dist }, W, H);
    const centre = new Vector3(100, -50, 0).project(cam);
    expect(centre.x).toBeCloseTo(0);
    expect(centre.y).toBeCloseTo(0);
    // 100 layout units to the right land 100 * zoom pixels from the centre.
    const right = new Vector3(200, -50, 0).project(cam);
    expect((right.x * W) / 2).toBeCloseTo(100 * zoom, 1);
  });

  it("frames every point it is given, without wasting most of the screen", () => {
    const pts: [number, number, number][] = [
      [-800, 300, 0],
      [900, -400, -600],
      [200, 100, 300],
    ];
    const o = fitOrbit(pts, 0.4, 0.95, W, H);
    expect(o).not.toBeNull();
    if (!o) return;
    const cam = new PerspectiveCamera();
    place(cam, o, W, H);
    let reach = 0;
    for (const [x, y, z] of pts) {
      const p = new Vector3(x, y, z).project(cam);
      reach = Math.max(reach, Math.abs(p.x), Math.abs(p.y));
    }
    expect(reach).toBeLessThan(1);
    expect(reach).toBeGreaterThan(0.5);
  });

  it("turns the short way round and zooms evenly", () => {
    const a = { tx: 0, ty: 0, tz: 0, yaw: 3, pitch: 0, dist: 100 };
    const b = { ...a, yaw: -3, dist: 10000 };
    const mid = blend(a, b, 0.5);
    expect(Math.abs(mid.yaw)).toBeGreaterThan(3);
    expect(mid.dist).toBeCloseTo(1000);
  });

  it("drags the scene with the pointer", () => {
    const o = { tx: 0, ty: 0, tz: 0, yaw: 0, pitch: 0, dist: distForZoom(1, H) };
    const moved = pan(o, 50, 0, H);
    expect(moved.tx).toBeCloseTo(-50);
    expect(moved.ty).toBeCloseTo(0);
  });
});

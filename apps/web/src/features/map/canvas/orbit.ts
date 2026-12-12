import { PerspectiveCamera, Vector3 } from "three";

/** A perspective camera circling a target: yaw turns around the vertical, pitch tilts away from straight down. */
export interface Orbit {
  tx: number;
  ty: number;
  tz: number;
  yaw: number;
  pitch: number;
  dist: number;
}

export const FOV = 40;
export const PITCH_3D = 0.95;
export const PITCH_MAX = 1.3;
export const DIST_MIN = 60;
export const DIST_MAX = 60000;

const HALF = Math.tan(((FOV / 2) * Math.PI) / 180);
const Z = new Vector3(0, 0, 1);
const tmp = new Vector3();

/** Distance at which a straight-down camera shows the ground at this zoom, matching the 2D camera. */
export const distForZoom = (zoom: number, height: number) => height / (2 * zoom * HALF);

/** Screen pixels per layout unit at the target. */
export const zoomForDist = (dist: number, height: number) => height / (2 * dist * HALF);

export function place(cam: PerspectiveCamera, o: Orbit, width: number, height: number) {
  cam.rotation.order = "ZXY";
  cam.rotation.set(o.pitch, 0, o.yaw);
  tmp.set(0, Math.sin(o.pitch), -Math.cos(o.pitch)).applyAxisAngle(Z, o.yaw);
  cam.position.set(o.tx, o.ty, o.tz).addScaledVector(tmp, -o.dist);
  cam.aspect = width / Math.max(1, height);
  cam.fov = FOV;
  cam.near = Math.max(1, o.dist * 0.02);
  cam.far = o.dist * 20 + 40000;
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
}

/** Points are in world space (y up). Returns the target and distance that frame them all. */
export function fitOrbit(
  points: readonly [number, number, number][],
  yaw: number,
  pitch: number,
  width: number,
  height: number,
): Orbit | null {
  if (!points.length) return null;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const p of points)
    for (let i = 0; i < 3; i++) {
      lo[i] = Math.min(lo[i] ?? 0, p[i] ?? 0);
      hi[i] = Math.max(hi[i] ?? 0, p[i] ?? 0);
    }
  const c = [0, 1, 2].map((i) => ((lo[i] ?? 0) + (hi[i] ?? 0)) / 2);
  const radius = Math.max(
    120,
    Math.hypot(
      (hi[0] ?? 0) - (lo[0] ?? 0),
      (hi[1] ?? 0) - (lo[1] ?? 0),
      (hi[2] ?? 0) - (lo[2] ?? 0),
    ) / 2,
  );
  const halfMin = Math.atan(HALF * Math.min(1, width / Math.max(1, height)));
  const o: Orbit = {
    tx: c[0] ?? 0,
    ty: c[1] ?? 0,
    tz: c[2] ?? 0,
    yaw,
    pitch,
    dist: Math.min(DIST_MAX, radius / Math.sin(halfMin)),
  };
  // A sphere round the box leaves wide margins; pull in until the box's corners just fit.
  const corners: [number, number, number][] = [];
  for (const x of [lo[0], hi[0]])
    for (const y of [lo[1], hi[1]])
      for (const z of [lo[2], hi[2]]) corners.push([x ?? 0, y ?? 0, z ?? 0]);
  for (let i = 0; i < 4; i++) {
    place(probe, o, width, height);
    let reach = 0;
    for (const [x, y, z] of corners) {
      tmp.set(x, y, z).project(probe);
      reach = Math.max(reach, Math.abs(tmp.x), Math.abs(tmp.y));
    }
    if (!Number.isFinite(reach) || reach <= 0) break;
    o.dist = clampDist(o.dist * (0.5 + 0.5 * (reach / 0.86)));
  }
  return o;
}

const probe = new PerspectiveCamera();

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Eased blend; distance moves geometrically so zooming feels even, yaw the short way round. */
export function blend(a: Orbit, b: Orbit, k: number): Orbit {
  const dy = wrap(b.yaw - a.yaw);
  return {
    tx: a.tx + (b.tx - a.tx) * k,
    ty: a.ty + (b.ty - a.ty) * k,
    tz: a.tz + (b.tz - a.tz) * k,
    yaw: a.yaw + dy * k,
    pitch: a.pitch + (b.pitch - a.pitch) * k,
    dist: a.dist * (b.dist / a.dist) ** k,
  };
}

/** Moves the target across the ground by a screen drag, so the scene follows the pointer. */
export function pan(o: Orbit, dx: number, dy: number, height: number): Orbit {
  const s = (2 * o.dist * HALF) / height;
  const rx = Math.cos(o.yaw);
  const ry = Math.sin(o.yaw);
  const fx = -Math.sin(o.yaw);
  const fy = Math.cos(o.yaw);
  const forward = dy / Math.max(0.35, Math.cos(o.pitch));
  return { ...o, tx: o.tx - (dx * rx - forward * fx) * s, ty: o.ty - (dx * ry - forward * fy) * s };
}

export const clampPitch = (p: number) => Math.min(PITCH_MAX, Math.max(0, p));
export const clampDist = (d: number) => Math.min(DIST_MAX, Math.max(DIST_MIN, d));

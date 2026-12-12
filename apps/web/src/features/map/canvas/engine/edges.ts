import { BufferAttribute, BufferGeometry, Color, LineSegments, Mesh, ShaderMaterial } from "three";
import type { Placed } from "@/features/map/views/types";
import {
  type DashStyle,
  inAnchor,
  outAnchor,
  type Relation,
  type Ribbon,
  type Rule,
} from "../scene";

const SEGMENTS = 20;
const ARROW = 8;
const DASH: Record<DashStyle, number> = { solid: 0, dashed: 1, dotted: 2, dashdot: 3 };

export interface Anchor {
  x: number;
  y: number;
  w: number;
  h: number;
}

type Point = [number, number];
type ZOf = (id: string) => number;

/** Lines test against the topics' depth in 3D but never hide one another. */
export function setLineDepth(m: ShaderMaterial, on: boolean) {
  m.depthTest = on;
  m.depthWrite = false;
}

function straight(a: Anchor, b: Anchor, segments = SEGMENTS): Point[] {
  const from: Point = [a.x + a.w / 2, a.y + a.h / 2];
  const to: Point = [b.x + b.w / 2, b.y + b.h / 2];
  return Array.from({ length: segments + 1 }, (_, i): Point => {
    const t = i / segments;
    return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
  });
}

/** Cubic with horizontal tangents between two points, in layout space. */
export function cubic(a: Point, b: Point, segments = SEGMENTS): Point[] {
  const bend = (b[0] - a[0]) / 2;
  const out: Point[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const u = 1 - t;
    const x =
      u * u * u * a[0] +
      3 * u * u * t * (a[0] + bend) +
      3 * u * t * t * (b[0] - bend) +
      t * t * t * b[0];
    const y = u * u * u * a[1] + 3 * u * u * t * a[1] + 3 * u * t * t * b[1] + t * t * t * b[1];
    out.push([x, y]);
  }
  return out;
}

/** Bottom of the upper box to the top of the lower one, with vertical tangents; side by side falls back to a curve. */
export function verticalPoints(a: Anchor, b: Anchor, segments = SEGMENTS): Point[] {
  const down = b.y >= a.y + a.h;
  const up = a.y >= b.y + b.h;
  if (!down && !up) return curvePoints(a, b);
  const from: Point = [a.x + a.w / 2, down ? a.y + a.h : a.y];
  const to: Point = [b.x + b.w / 2, down ? b.y : b.y + b.h];
  const bend = (to[1] - from[1]) / 2;
  const out: Point[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const u = 1 - t;
    const x =
      u * u * u * from[0] + 3 * u * u * t * from[0] + 3 * u * t * t * to[0] + t * t * t * to[0];
    const y =
      u * u * u * from[1] +
      3 * u * u * t * (from[1] + bend) +
      3 * u * t * t * (to[1] - bend) +
      t * t * t * to[1];
    out.push([x, y]);
  }
  return out;
}

/** A cubic that bulges out to `reach` on the right, from one right edge to another. */
function loop(a: Point, b: Point, reach: number, segments = SEGMENTS): Point[] {
  const out: Point[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const u = 1 - t;
    const x = u * u * u * a[0] + 3 * u * u * t * reach + 3 * u * t * t * reach + t * t * t * b[0];
    const y = u * u * u * a[1] + 3 * u * u * t * a[1] + 3 * u * t * t * b[1] + t * t * t * b[1];
    out.push([x, y]);
  }
  return out;
}

/** Down from under the parent, then right into the child, as an indented list draws it; resampled to `segments`. */
export function elbowPoints(a: Placed, b: Placed, segments = SEGMENTS): Point[] {
  const x0 = a.x + ELBOW_INDENT;
  const [x1, y1] = inAnchor(b);
  const y0 = a.y + a.h;
  const r = Math.min(8, Math.abs(y1 - y0), Math.abs(x1 - x0));
  const path: Point[] = [
    [x0, y0],
    [x0, y1 - r],
  ];
  for (let i = 1; i <= 4; i++) {
    const t = (i / 4) * (Math.PI / 2);
    path.push([x0 + r - r * Math.cos(t), y1 - r + r * Math.sin(t)]);
  }
  path.push([x1, y1]);
  const lengths = path
    .slice(1)
    .map((p, i) => Math.hypot(p[0] - (path[i]?.[0] ?? 0), p[1] - (path[i]?.[1] ?? 0)));
  const total = lengths.reduce((s, l) => s + l, 0) || 1;
  const out: Point[] = [];
  for (let k = 0; k <= segments; k++) {
    let want = (k / segments) * total;
    let i = 0;
    while (i < lengths.length - 1 && want > (lengths[i] ?? 0)) want -= lengths[i++] ?? 0;
    const p = path[i] as Point;
    const q = path[i + 1] as Point;
    const t = (lengths[i] ?? 0) > 0 ? want / (lengths[i] ?? 1) : 0;
    out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
  }
  return out;
}

/** How far right of its parent's left edge an indented child's line drops. */
export const ELBOW_INDENT = 14;

/** Curve between the facing sides of two node boxes, for relations. */
export function curvePoints(a: Anchor, b: Anchor): Point[] {
  // Boxes stacked in one column join with a loop out to the right, never through each other.
  if (a.x < b.x + b.w + 40 && b.x < a.x + a.w + 40) {
    const out = Math.max(a.x + a.w, b.x + b.w);
    return loop([a.x + a.w, a.y + a.h / 2], [b.x + b.w, b.y + b.h / 2], out + 36);
  }
  const right = b.x + b.w / 2 >= a.x + a.w / 2;
  const from: Point = [right ? a.x + a.w : a.x, a.y + a.h / 2];
  const to: Point = [right ? b.x : b.x + b.w, b.y + b.h / 2];
  return cubic(from, to);
}

const ribbonVertex = /* glsl */ `
attribute vec2 aCenter;
attribute float aZ;
attribute vec2 aNormal;
attribute float aSide;
attribute float aWidth;
attribute vec4 aColor;
uniform float uZoom;
varying vec4 vColor;
void main() {
  // Never thinner than about one device pixel, so branch lines survive zooming out.
  float hw = max(aWidth * 0.5, 0.6 / uZoom);
  vec2 p = aCenter + aNormal * aSide * hw;
  vColor = aColor;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p.x, -p.y, aZ, 1.0);
}`;

const ribbonFragment = /* glsl */ `
varying vec4 vColor;
void main() {
  gl_FragColor = vColor;
}`;

const tmp = new Color();

/** Tapered branch lines, XMind style, as one triangle mesh. */
export class RibbonMesh {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private uniforms = { uZoom: { value: 1 } };

  constructor() {
    this.mesh = new Mesh(
      new BufferGeometry(),
      new ShaderMaterial({
        vertexShader: ribbonVertex,
        fragmentShader: ribbonFragment,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        uniforms: this.uniforms,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  set(ribbons: readonly Ribbon[], rectOf: (id: string) => Placed | undefined, zOf: ZOf) {
    const perRibbon = (SEGMENTS + 1) * 2;
    const n = ribbons.length * perRibbon;
    const center = new Float32Array(n * 2);
    const zs = new Float32Array(n);
    const normal = new Float32Array(n * 2);
    const side = new Float32Array(n);
    const width = new Float32Array(n);
    const color = new Float32Array(n * 4);
    const index: number[] = [];
    let v = 0;
    for (const r of ribbons) {
      const a = rectOf(r.from);
      const b = rectOf(r.to);
      if (!a || !b) continue;
      const dir = b.side === -1 ? -1 : 1;
      const pts = r.elbow ? elbowPoints(a, b) : cubic(outAnchor(a, dir), inAnchor(b));
      tmp.set(r.color);
      const za = zOf(r.from);
      const zb = zOf(r.to);
      const base = v;
      pts.forEach((pt, i) => {
        const prev = pts[Math.max(0, i - 1)] as Point;
        const next = pts[Math.min(pts.length - 1, i + 1)] as Point;
        let tx = next[0] - prev[0];
        let ty = next[1] - prev[1];
        const len = Math.hypot(tx, ty) || 1;
        tx /= len;
        ty /= len;
        const w = r.w0 + (r.w1 - r.w0) * (i / SEGMENTS);
        for (const s of [-1, 1]) {
          center.set(pt, v * 2);
          zs[v] = za + (zb - za) * (i / SEGMENTS);
          normal.set([-ty, tx], v * 2);
          side[v] = s;
          width[v] = w;
          color.set([tmp.r, tmp.g, tmp.b, r.alpha], v * 4);
          v++;
        }
      });
      for (let i = 0; i < SEGMENTS; i++) {
        const k = base + i * 2;
        index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    const g = this.mesh.geometry;
    g.setAttribute("aCenter", new BufferAttribute(center, 2));
    g.setAttribute("aZ", new BufferAttribute(zs, 1));
    g.setAttribute("aNormal", new BufferAttribute(normal, 2));
    g.setAttribute("aSide", new BufferAttribute(side, 1));
    g.setAttribute("aWidth", new BufferAttribute(width, 1));
    g.setAttribute("aColor", new BufferAttribute(color, 4));
    // three needs a position attribute to size the draw; the shader positions from aCenter.
    g.setAttribute("position", new BufferAttribute(new Float32Array(v * 3), 3));
    g.setIndex(index);
  }

  setZoom(zoom: number) {
    this.uniforms.uZoom.value = zoom;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

const lineVertex = /* glsl */ `
attribute float aDist;
attribute vec4 aColor;
attribute float aDash;
varying float vDist;
varying vec4 vColor;
varying float vDash;
void main() {
  vDist = aDist;
  vColor = aColor;
  vDash = aDash;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const lineFragment = /* glsl */ `
uniform float uZoom;
varying float vDist;
varying vec4 vColor;
varying float vDash;
void main() {
  float px = vDist * uZoom;
  if (vDash > 0.5 && vDash < 1.5 && mod(px, 10.0) > 6.0) discard;
  if (vDash > 1.5 && vDash < 2.5 && mod(px, 5.0) > 1.8) discard;
  if (vDash > 2.5) {
    float m = mod(px, 15.0);
    if ((m > 7.0 && m < 9.5) || m > 11.0) discard;
  }
  gl_FragColor = vColor;
}`;

/** Relations (supports, contradicts and the rest) as thin dashed curves. */
export class RelationMesh {
  readonly lines: LineSegments<BufferGeometry, ShaderMaterial>;
  private uniforms = { uZoom: { value: 1 } };

  constructor() {
    this.lines = new LineSegments(
      new BufferGeometry(),
      new ShaderMaterial({
        vertexShader: lineVertex,
        fragmentShader: lineFragment,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        uniforms: this.uniforms,
      }),
    );
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 3;
  }

  set(relations: readonly Relation[], rectOf: (id: string) => Anchor | undefined, zOf: ZOf) {
    const verts = relations.length * (SEGMENTS + 2) * 2;
    const pos = new Float32Array(verts * 3);
    const dist = new Float32Array(verts);
    const color = new Float32Array(verts * 4);
    const dash = new Float32Array(verts);
    let v = 0;
    for (const e of relations) {
      const a = rectOf(e.from);
      const b = rectOf(e.to);
      if (!a || !b) continue;
      const pts = e.thread ? straight(a, b) : e.vertical ? verticalPoints(a, b) : curvePoints(a, b);
      tmp.set(e.color);
      const za = zOf(e.from);
      const zb = zOf(e.to);
      const zAt = (i: number) => za + (zb - za) * (i / SEGMENTS);
      let d = 0;
      for (let i = 0; i < SEGMENTS; i++) {
        const p = pts[i] as Point;
        const q = pts[i + 1] as Point;
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        for (const [pt, dd, z] of [
          [p, d, zAt(i)],
          [q, d + len, zAt(i + 1)],
        ] as const) {
          pos.set([pt[0], -pt[1], z], v * 3);
          dist[v] = dd;
          color.set([tmp.r, tmp.g, tmp.b, e.alpha], v * 4);
          dash[v] = DASH[e.dash];
          v++;
        }
        d += len;
      }
      if (e.arrow) {
        const tip = pts[SEGMENTS] as Point;
        const back = pts[SEGMENTS - 2] as Point;
        const len = Math.hypot(tip[0] - back[0], tip[1] - back[1]) || 1;
        const ux = (tip[0] - back[0]) / len;
        const uy = (tip[1] - back[1]) / len;
        for (const s of [-1, 1]) {
          const wing: Point = [
            tip[0] - ux * ARROW + uy * ARROW * 0.55 * s,
            tip[1] - uy * ARROW - ux * ARROW * 0.55 * s,
          ];
          for (const pt of [tip, wing]) {
            pos.set([pt[0], -pt[1], zb], v * 3);
            dist[v] = 0;
            color.set([tmp.r, tmp.g, tmp.b, e.alpha], v * 4);
            dash[v] = 0;
            v++;
          }
        }
      }
    }
    const g = this.lines.geometry;
    g.setAttribute("position", new BufferAttribute(pos, 3));
    g.setAttribute("aDist", new BufferAttribute(dist, 1));
    g.setAttribute("aColor", new BufferAttribute(color, 4));
    g.setAttribute("aDash", new BufferAttribute(dash, 1));
    g.setDrawRange(0, v);
  }

  setZoom(zoom: number) {
    this.uniforms.uZoom.value = zoom;
  }

  dispose() {
    this.lines.geometry.dispose();
    this.lines.material.dispose();
  }
}

/** Lane dividers and axes: plain straight lines under everything else. */
export class RuleMesh {
  readonly lines: LineSegments<BufferGeometry, ShaderMaterial>;

  constructor() {
    this.lines = new LineSegments(
      new BufferGeometry(),
      new ShaderMaterial({
        vertexShader: lineVertex,
        fragmentShader: lineFragment,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        uniforms: { uZoom: { value: 1 } },
      }),
    );
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 0;
  }

  set(rules: readonly Rule[]) {
    const n = rules.length * 2;
    const pos = new Float32Array(n * 3);
    const color = new Float32Array(n * 4);
    rules.forEach((r, i) => {
      const [x0, y0, x1, y1] = r.points;
      tmp.set(r.color);
      pos.set([x0, -y0, 0, x1, -y1, 0], i * 6);
      color.set([tmp.r, tmp.g, tmp.b, 1, tmp.r, tmp.g, tmp.b, 1], i * 8);
    });
    const g = this.lines.geometry;
    g.setAttribute("position", new BufferAttribute(pos, 3));
    g.setAttribute("aDist", new BufferAttribute(new Float32Array(n), 1));
    g.setAttribute("aColor", new BufferAttribute(color, 4));
    g.setAttribute("aDash", new BufferAttribute(new Float32Array(n), 1));
    g.setDrawRange(0, n);
  }

  dispose() {
    this.lines.geometry.dispose();
    this.lines.material.dispose();
  }
}

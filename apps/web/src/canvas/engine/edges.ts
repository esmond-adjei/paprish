import { BufferAttribute, BufferGeometry, Color, LineSegments, Mesh, ShaderMaterial } from "three";
import type { Placed } from "@/views/mind/layout";
import { type DashStyle, inAnchor, outAnchor, type Relation, type Ribbon } from "../scene";

const SEGMENTS = 20;
const DASH: Record<DashStyle, number> = { solid: 0, dashed: 1, dotted: 2, dashdot: 3 };

export interface Anchor {
  x: number;
  y: number;
  w: number;
  h: number;
}

type Point = [number, number];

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

/** Curve between the facing sides of two node boxes, for relations. */
export function curvePoints(a: Anchor, b: Anchor): Point[] {
  const ac = a.x + a.w / 2;
  const bc = b.x + b.w / 2;
  const right = bc >= ac;
  const from: Point = [right ? a.x + a.w : a.x, a.y + a.h / 2];
  const to: Point = [right ? b.x : b.x + b.w, b.y + b.h / 2];
  if (Math.abs(from[0] - to[0]) < 40)
    return cubic([a.x + a.w, a.y + a.h / 2], [b.x + b.w, b.y + b.h / 2]);
  return cubic(from, to);
}

const ribbonVertex = /* glsl */ `
attribute vec2 aCenter;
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
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p.x, -p.y, 0.0, 1.0);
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

  set(ribbons: readonly Ribbon[], rectOf: (id: string) => Placed | undefined) {
    const perRibbon = (SEGMENTS + 1) * 2;
    const n = ribbons.length * perRibbon;
    const center = new Float32Array(n * 2);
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
      const pts = cubic(outAnchor(a, dir), inAnchor(b));
      tmp.set(r.color);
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

  set(relations: readonly Relation[], rectOf: (id: string) => Anchor | undefined) {
    const verts = relations.length * SEGMENTS * 2;
    const pos = new Float32Array(verts * 3);
    const dist = new Float32Array(verts);
    const color = new Float32Array(verts * 4);
    const dash = new Float32Array(verts);
    let v = 0;
    for (const e of relations) {
      const a = rectOf(e.from);
      const b = rectOf(e.to);
      if (!a || !b) continue;
      const pts = curvePoints(a, b);
      tmp.set(e.color);
      let d = 0;
      for (let i = 0; i < SEGMENTS; i++) {
        const p = pts[i] as Point;
        const q = pts[i + 1] as Point;
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        for (const [pt, dd] of [
          [p, d],
          [q, d + len],
        ] as const) {
          pos.set([pt[0], -pt[1], 0], v * 3);
          dist[v] = dd;
          color.set([tmp.r, tmp.g, tmp.b, e.alpha], v * 4);
          dash[v] = DASH[e.dash];
          v++;
        }
        d += len;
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

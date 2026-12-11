import { BufferAttribute, BufferGeometry, Color, LineSegments, ShaderMaterial } from "three";
import type { DashStyle, EdgeVisual } from "../scene";

const SEGMENTS = 20;
const DASH: Record<DashStyle, number> = { solid: 0, dashed: 1, dotted: 2, dashdot: 3 };

const vertex = /* glsl */ `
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

const fragment = /* glsl */ `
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

export interface Anchor {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Cubic from the facing sides of two cards, horizontal tangents, in layout space. */
export function curvePoints(a: Anchor, b: Anchor): [number, number][] {
  let x1: number;
  let x2: number;
  let bend: number;
  if (b.x >= a.x + a.w) {
    x1 = a.x + a.w;
    x2 = b.x;
    bend = (x2 - x1) / 2;
  } else if (b.x + b.w <= a.x) {
    x1 = a.x;
    x2 = b.x + b.w;
    bend = (x2 - x1) / 2;
  } else {
    x1 = a.x + a.w;
    x2 = b.x + b.w;
    bend = 60;
  }
  const y1 = a.y + a.h / 2;
  const y2 = b.y + b.h / 2;
  const c1x = x1 + bend;
  const c2x = b.x >= a.x + a.w || b.x + b.w <= a.x ? x2 - bend : x2 + bend;
  const out: [number, number][] = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    const t = i / SEGMENTS;
    const u = 1 - t;
    out.push([
      u * u * u * x1 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x2,
      u * u * u * y1 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y2,
    ]);
  }
  return out;
}

const tmp = new Color();

export class EdgeMesh {
  readonly lines: LineSegments<BufferGeometry, ShaderMaterial>;

  constructor() {
    this.lines = new LineSegments(
      new BufferGeometry(),
      new ShaderMaterial({
        vertexShader: vertex,
        fragmentShader: fragment,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        uniforms: { uZoom: { value: 1 } },
      }),
    );
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 1;
  }

  /** In dot mode cards shrink to their centres, so curves anchor there. */
  set(edges: readonly EdgeVisual[], rectOf: (id: string) => Anchor | undefined, dots: boolean) {
    const verts = edges.length * SEGMENTS * 2;
    const pos = new Float32Array(verts * 3);
    const dist = new Float32Array(verts);
    const color = new Float32Array(verts * 4);
    const dash = new Float32Array(verts);
    let v = 0;
    for (const e of edges) {
      let a = rectOf(e.from.id);
      let b = rectOf(e.to.id);
      if (!a || !b) continue;
      if (dots) {
        a = { x: a.x + a.w / 2, y: a.y + a.h / 2, w: 0, h: 0 };
        b = { x: b.x + b.w / 2, y: b.y + b.h / 2, w: 0, h: 0 };
      }
      const pts = curvePoints(a, b);
      tmp.set(e.color);
      let d = 0;
      for (let i = 0; i < SEGMENTS; i++) {
        const p = pts[i] as [number, number];
        const q = pts[i + 1] as [number, number];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        for (const [pt, dd] of [
          [p, d],
          [q, d + len],
        ] as const) {
          pos[v * 3] = pt[0];
          pos[v * 3 + 1] = -pt[1];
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
    const u = this.lines.material.uniforms.uZoom;
    if (u) u.value = zoom;
  }

  dispose() {
    this.lines.geometry.dispose();
    this.lines.material.dispose();
  }
}

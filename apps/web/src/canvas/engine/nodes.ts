import {
  BufferAttribute,
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
} from "three";
import type { NodeVisual } from "../scene";

const vertex = /* glsl */ `
attribute vec4 iRect;
attribute vec3 iFill;
attribute vec3 iStroke;
attribute vec4 iStyle;
attribute float iFlags;
uniform float uZoom;
uniform float uFar;
uniform float uDotPx;
varying vec2 vPx;
varying vec2 vSize;
varying vec3 vFill;
varying vec3 vStroke;
varying vec4 vStyle;
varying float vFlags;

void main() {
  vec2 uv = position.xy;
  float importance = fract(iFlags);
  vec2 size = uFar > 0.5 ? vec2(uDotPx * (0.55 + 0.9 * importance) / uZoom) : iRect.zw;
  vec2 origin = uFar > 0.5
    ? vec2(iRect.x + iRect.z * 0.5 - size.x * 0.5, -(iRect.y + iRect.w * 0.5 - size.y * 0.5))
    : vec2(iRect.x, -iRect.y);
  vec2 world = vec2(origin.x + uv.x * size.x, origin.y - uv.y * size.y);
  vSize = size * uZoom;
  vPx = uv * vSize;
  vFill = iFill;
  vStroke = iStroke;
  vStyle = iStyle;
  vFlags = iFlags;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(world, 0.0, 1.0);
}`;

const fragment = /* glsl */ `
uniform float uFar;
uniform float uZoom;
uniform vec3 uAccent;
uniform vec3 uOnAccent;
uniform vec3 uDot;
varying vec2 vPx;
varying vec2 vSize;
varying vec3 vFill;
varying vec3 vStroke;
varying vec4 vStyle;
varying float vFlags;

void main() {
  float alpha = vStyle.x;
  float flags = floor(vFlags);
  bool selected = mod(flags, 2.0) > 0.5;
  bool contribution = mod(floor(flags / 2.0), 2.0) > 0.5;
  bool dashed = vStyle.y > 0.5;
  if (uFar > 0.5) {
    float r = vSize.x * 0.5;
    float d = length(vPx - vSize * 0.5);
    float a = 1.0 - smoothstep(r - 1.0, r, d);
    if (a <= 0.0) discard;
    gl_FragColor = vec4(selected ? uAccent : uDot, alpha * a);
    return;
  }
  float dx = min(vPx.x, vSize.x - vPx.x);
  float dy = min(vPx.y, vSize.y - vPx.y);
  vec3 color = vFill;
  float strokePx = vStyle.w;
  if (min(dx, dy) < strokePx) {
    float along = dx < dy ? vPx.y : vPx.x;
    if (!dashed || mod(along, 9.0) < 5.0) color = vStroke;
  }
  if (vStyle.z > 0.0 && vPx.y < vStyle.z) color = vStroke;
  if (contribution) {
    // Anchored in world units so it stays in the corner the label leaves free.
    vec2 c = vec2(vSize.x - 10.0 * uZoom, 10.0 * uZoom);
    float r = clamp(4.0 * uZoom, 2.5, 5.0);
    if (length(vPx - c) < r) color = selected ? uOnAccent : uAccent;
  }
  gl_FragColor = vec4(color, alpha);
}`;

/** Base far-tier dot diameter in CSS pixels; importance scales it from 0.55x to 1.45x. */
export const DOT_SIZE_PX = 9;

const tmp = new Color();
const rgb = (hex: string, out: Float32Array, i: number) => {
  tmp.set(hex);
  out[i] = tmp.r;
  out[i + 1] = tmp.g;
  out[i + 2] = tmp.b;
};

const INSTANCED: [name: string, size: number][] = [
  ["iRect", 4],
  ["iFill", 3],
  ["iStroke", 3],
  ["iStyle", 4],
  ["iFlags", 1],
];

function makeGeometry(capacity: number, from?: InstancedBufferGeometry): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  g.setAttribute(
    "position",
    new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3),
  );
  g.setIndex([0, 2, 1, 0, 3, 2]);
  for (const [name, size] of INSTANCED) {
    const data = new Float32Array(capacity * size);
    const prev = from?.getAttribute(name);
    if (prev) data.set(prev.array as Float32Array);
    g.setAttribute(name, new InstancedBufferAttribute(data, size));
  }
  g.instanceCount = from?.instanceCount ?? 0;
  return g;
}

export class NodeMesh {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private capacity: number;
  private uniforms = {
    uZoom: { value: 1 },
    uFar: { value: 0 },
    uDotPx: { value: DOT_SIZE_PX },
    uAccent: { value: new Color() },
    uOnAccent: { value: new Color() },
    uDot: { value: new Color() },
  };

  constructor() {
    const material = new ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: this.uniforms,
    });
    this.mesh = new Mesh(makeGeometry(64), material);
    this.capacity = 64;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  // three caches a geometry's instance limit on its first draw, so growing needs a fresh geometry.
  private ensure(n: number) {
    if (n <= this.capacity) return;
    this.capacity = Math.max(n, this.capacity * 2);
    const old = this.mesh.geometry;
    this.mesh.geometry = makeGeometry(this.capacity, old);
    old.dispose();
  }

  setPalette(accent: string, onAccent: string, dot: string) {
    this.uniforms.uAccent.value.set(accent);
    this.uniforms.uOnAccent.value.set(onAccent);
    this.uniforms.uDot.value.set(dot);
  }

  setStyles(nodes: readonly NodeVisual[]) {
    this.ensure(nodes.length);
    const g = this.mesh.geometry;
    const fill = g.getAttribute("iFill") as InstancedBufferAttribute;
    const stroke = g.getAttribute("iStroke") as InstancedBufferAttribute;
    const style = g.getAttribute("iStyle") as InstancedBufferAttribute;
    const flags = g.getAttribute("iFlags") as InstancedBufferAttribute;
    const f = fill.array as Float32Array;
    const s = stroke.array as Float32Array;
    const st = style.array as Float32Array;
    const fl = flags.array as Float32Array;
    nodes.forEach((n, i) => {
      rgb(n.fill, f, i * 3);
      rgb(n.stroke, s, i * 3);
      st[i * 4] = n.alpha;
      st[i * 4 + 1] = n.dashed ? 1 : 0;
      st[i * 4 + 2] = n.topRulePx;
      st[i * 4 + 3] = n.strokePx;
      // Whole part carries flags, fraction carries importance (sizes far-tier dots).
      fl[i] = (n.selected ? 1 : 0) + (n.contribution ? 2 : 0) + Math.min(n.importance, 0.99);
    });
    for (const a of [fill, stroke, style, flags]) a.needsUpdate = true;
    g.instanceCount = nodes.length;
  }

  /** Rects in layout space (y down); written every frame while a layout transition runs. */
  setRects(rects: Float32Array, count: number) {
    this.ensure(count);
    const attr = this.mesh.geometry.getAttribute("iRect") as InstancedBufferAttribute;
    (attr.array as Float32Array).set(rects.subarray(0, count * 4));
    attr.needsUpdate = true;
  }

  setView(zoom: number, far: boolean) {
    this.uniforms.uZoom.value = zoom;
    this.uniforms.uFar.value = far ? 1 : 0;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

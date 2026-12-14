import {
  BufferAttribute,
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
} from "three";
import { UNDERLINE } from "@/features/map/views/mind/style";
import type { Badge, Floor, NodeVisual } from "../scene";

const KIND = { box: 0, underline: 1, badge: 2 } as const;
const RING = { none: 0, neighbour: 1, selected: 2 } as const;

const vertex = /* glsl */ `
attribute vec4 iRect;
attribute vec4 iFill;
attribute vec3 iStroke;
attribute vec4 iStyle;
attribute float iFlags;
attribute float iZ;
uniform float uZoom;
uniform float uPadPx;
uniform float uCut;
varying float vFade;
varying vec2 vPx;
varying vec2 vOuter;
varying vec2 vInner;
varying vec4 vFill;
varying vec3 vStroke;
varying vec4 vStyle;
varying float vFlags;

void main() {
  float pad = uPadPx / uZoom;
  vec2 origin = iRect.xy - pad;
  vec2 size = iRect.zw + 2.0 * pad;
  vec2 world = origin + position.xy * size;
  vOuter = size * uZoom;
  vInner = iRect.zw * uZoom;
  vPx = position.xy * vOuter;
  vFill = iFill;
  vStroke = iStroke;
  vStyle = iStyle;
  vFlags = iFlags;
  // Floors above the camera's dive fade out of the way.
  vFade = 1.0 - smoothstep(uCut, uCut + 120.0, iZ);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(world.x, -world.y, iZ, 1.0);
}`;

const fragment = /* glsl */ `
uniform float uZoom;
uniform float uPadPx;
uniform float uUnderline;
uniform vec3 uAccent;
uniform vec3 uPage;
varying vec2 vPx;
varying vec2 vOuter;
varying vec2 vInner;
varying vec4 vFill;
varying vec3 vStroke;
varying vec4 vStyle;
varying float vFlags;
varying float vFade;

float sdRound(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  float alpha = vStyle.x;
  bool dashed = vStyle.y > 0.5;
  float radius = min(vStyle.z * uZoom, min(vInner.x, vInner.y) * 0.5);
  float kind = vStyle.w;
  float flags = floor(vFlags);
  float ring = mod(flags, 4.0);
  bool contribution = flags >= 4.0;

  vec2 c = vPx - vOuter * 0.5;
  vec2 local = vPx - vec2(uPadPx);
  float d = sdRound(c, vInner * 0.5, radius);
  vec4 col = vec4(0.0);

  if (kind > 1.5) {
    float r = vInner.y * 0.5;
    float dc = sdRound(c, vInner * 0.5, r);
    float bw = max(1.6 * uZoom, 1.2);
    col = vec4(dc > -bw ? vStroke : vFill.rgb, 1.0 - smoothstep(-0.7, 0.7, dc));
  } else if (kind > 0.5) {
    float ul = max(uUnderline * uZoom, 1.2);
    bool inX = local.x >= 0.0 && local.x <= vInner.x;
    bool band = inX && local.y >= vInner.y - ul && local.y <= vInner.y;
    if (band && !(dashed && mod(local.x, 9.0) > 5.0)) {
      col = vec4(vStroke, 1.0);
    } else if (vFill.a > 0.0 && local.y < vInner.y - ul) {
      float dh = sdRound(c - vec2(0.0, -ul * 0.5), vec2(vInner.x, vInner.y - ul) * 0.5, radius);
      col = vec4(vFill.rgb, vFill.a * (1.0 - smoothstep(-0.7, 0.7, dh)));
    }
  } else {
    float a = 1.0 - smoothstep(-0.7, 0.7, d);
    vec3 rgb = vFill.rgb;
    if (dashed && d > -2.0 && mod(local.x + local.y, 10.0) < 5.0) rgb = vStroke;
    col = vec4(rgb, vFill.a * a);
  }

  if (contribution && kind < 1.5) {
    float cy = kind > 0.5 ? (vInner.y - max(uUnderline * uZoom, 1.2)) * 0.5 : vInner.y * 0.5;
    vec2 dot = vec2(vInner.x - 7.0 * uZoom, cy);
    float rd = max(3.0 * uZoom, 2.0);
    float dd = length(local - dot) - rd;
    if (dd < 0.7) col = vec4(kind > 0.5 ? uAccent : vStroke, max(col.a, 1.0 - smoothstep(-0.7, 0.7, dd)));
  }

  // Selection sits outside the node with a small gap, so it never covers text.
  if (ring > 0.5) {
    float inner = 2.0;
    float outer = ring > 1.5 ? 4.5 : 3.2;
    float m = smoothstep(inner - 0.7, inner + 0.3, d) * (1.0 - smoothstep(outer - 0.3, outer + 0.7, d));
    if (m > 0.0) col = vec4(mix(col.rgb, uAccent, m), max(col.a, m * (ring > 1.5 ? 1.0 : 0.7)));
  }

  col.a *= vFade;
  if (col.a <= 0.003) discard;
  // Dimmed nodes fade towards the page colour but stay solid, so nothing behind the map shows through them.
  gl_FragColor = vec4(mix(uPage, col.rgb, alpha), col.a);
}`;

const tmp = new Color();
const rgb = (hex: string, out: Float32Array, i: number) => {
  tmp.set(hex);
  out[i] = tmp.r;
  out[i + 1] = tmp.g;
  out[i + 2] = tmp.b;
};

const INSTANCED: [name: string, size: number][] = [
  ["iRect", 4],
  ["iFill", 4],
  ["iStroke", 3],
  ["iStyle", 4],
  ["iFlags", 1],
  ["iZ", 1],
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

/** Nodes and their collapse badges, as one instanced draw. Rects are in layout space (y down). */
export class NodeMesh {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private capacity: number;
  private nodeCount = 0;
  private badgeColour = "#ffffff";
  private uniforms = {
    uZoom: { value: 1 },
    uPadPx: { value: 6 },
    uUnderline: { value: UNDERLINE },
    uAccent: { value: new Color() },
    uPage: { value: new Color() },
    uCut: { value: 1e9 },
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

  private attr(name: string) {
    return this.mesh.geometry.getAttribute(name) as InstancedBufferAttribute;
  }

  setPalette(accent: string, page: string) {
    this.uniforms.uAccent.value.set(accent);
    this.uniforms.uPage.value.set(page);
    this.badgeColour = page;
  }

  setStyles(nodes: readonly NodeVisual[], badges: readonly Badge[]) {
    const total = nodes.length + badges.length;
    this.ensure(total);
    const f = this.attr("iFill").array as Float32Array;
    const s = this.attr("iStroke").array as Float32Array;
    const st = this.attr("iStyle").array as Float32Array;
    const fl = this.attr("iFlags").array as Float32Array;
    nodes.forEach((n, i) => {
      rgb(n.fill, f, i * 4);
      f[i * 4 + 3] = n.fillAlpha;
      rgb(n.stroke, s, i * 3);
      st.set([n.alpha, n.dashed ? 1 : 0, n.radius, KIND[n.kind]], i * 4);
      // Whole part carries the ring and contribution flags, the fraction carries importance.
      fl[i] = RING[n.ring] + (n.contribution ? 4 : 0) + Math.min(n.importance, 0.99);
    });
    badges.forEach((b, j) => {
      const i = nodes.length + j;
      rgb(this.badgeColour, f, i * 4);
      f[i * 4 + 3] = 1;
      rgb(b.colour, s, i * 3);
      st.set([b.alpha, 0, b.r, KIND.badge], i * 4);
      fl[i] = 0;
    });
    for (const n of ["iFill", "iStroke", "iStyle", "iFlags"]) this.attr(n).needsUpdate = true;
    this.nodeCount = nodes.length;
    this.mesh.geometry.instanceCount = total;
  }

  /** Translucent floors with a dashed edge, for the depth stack. */
  setFloors(floors: readonly Floor[]) {
    this.ensure(floors.length);
    const f = this.attr("iFill").array as Float32Array;
    const s = this.attr("iStroke").array as Float32Array;
    const st = this.attr("iStyle").array as Float32Array;
    const fl = this.attr("iFlags").array as Float32Array;
    floors.forEach((p, i) => {
      rgb(p.fill, f, i * 4);
      f[i * 4 + 3] = 0.055;
      rgb(p.stroke, s, i * 3);
      st.set([1, 1, 28, KIND.box], i * 4);
      fl[i] = 0;
    });
    for (const n of ["iFill", "iStroke", "iStyle", "iFlags"]) this.attr(n).needsUpdate = true;
    this.nodeCount = floors.length;
    this.mesh.geometry.instanceCount = floors.length;
  }

  /** Node rects first, then badge rects, in the order given to setStyles; heights alongside. */
  setRects(rects: Float32Array, zs: Float32Array, count: number) {
    this.ensure(count);
    const attr = this.attr("iRect");
    (attr.array as Float32Array).set(rects.subarray(0, count * 4));
    attr.needsUpdate = true;
    const z = this.attr("iZ");
    (z.array as Float32Array).set(zs.subarray(0, count));
    z.needsUpdate = true;
  }

  setCut(z: number) {
    this.uniforms.uCut.value = z;
  }

  /** 3D draws in depth order with a depth buffer; 2D draws in a fixed order without one. */
  setDepth(on: boolean, write: boolean, order: number) {
    this.mesh.material.depthTest = on;
    this.mesh.material.depthWrite = on && write;
    this.mesh.renderOrder = order;
  }

  get nodes() {
    return this.nodeCount;
  }

  setZoom(zoom: number) {
    this.uniforms.uZoom.value = zoom;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

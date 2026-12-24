import { Group } from "three";
import type { Placed } from "@/features/map/views/types";
import type { Palette } from "@/lib/palette";
import { declutter, type Label, nodeBox } from "../declutter";
import { type Badge, badgeCentre, type NodeVisual, type Scene } from "../scene";
import { tierOf } from "../tiers";
import { RelationMesh, RibbonMesh, RuleMesh, setLineDepth } from "./edges";
import { NodeMesh } from "./nodes";
import { fadeEnd, type Item, nodeItems, type Viewport } from "./text";
import { TextLayer } from "./textLayer";

const TWEEN_MS = 260;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Owns every GPU object for one paper. React hands it scenes; it draws them. */
export class Engine {
  readonly group = new Group();
  private nodeMesh = new NodeMesh();
  private ribbons = new RibbonMesh();
  private relations = new RelationMesh();
  private rules = new RuleMesh();
  private floors = new NodeMesh();
  private spread = 0;
  private cut = 1e9;
  private zs = new Float32Array(0);
  private text: TextLayer;
  private scene: Scene = {
    nodes: [],
    badges: [],
    ribbons: [],
    relations: [],
    notes: [],
    rules: [],
    floors: [],
    relationsBehind: false,
    focus: null,
  };
  private current = new Map<string, Placed>();
  private from = new Map<string, Placed>();
  private tweenStart = -1;
  private rects = new Float32Array(0);
  private lastView = "";
  private textDirty = true;
  private badgeWidth = new Map<string, number>();

  constructor(onTextSynced: () => void) {
    this.group.add(
      this.floors.mesh,
      this.rules.lines,
      this.ribbons.mesh,
      this.nodeMesh.mesh,
      this.relations.lines,
    );
    this.set3D(false);
    this.text = new TextLayer(this.group, onTextSynced);
  }

  setPalette(p: Palette) {
    this.nodeMesh.setPalette(p.accent, p.page);
    this.textDirty = true;
  }

  /** Styles always update; positions tween only when the layout itself changed. */
  setScene(scene: Scene, layoutChanged: boolean, animate: boolean, now: number) {
    if (layoutChanged) {
      const prev = this.current;
      this.from = new Map();
      const next = new Map<string, Placed>();
      for (const v of scene.nodes) {
        const target = v.rect;
        const start = prev.get(v.id) ?? (v.rect.parent ? prev.get(v.rect.parent) : undefined);
        const tween = animate && start !== undefined;
        // New nodes grow out of their parent's position.
        const origin = tween && start ? { ...target, x: start.x, y: start.y } : target;
        this.from.set(v.id, origin);
        next.set(v.id, { ...origin });
      }
      this.current = next;
      this.tweenStart = animate ? now : -1;
    }
    this.scene = scene;
    this.badgeWidth = new Map(scene.badges.map((b) => [b.id, b.hw]));
    this.nodeMesh.setStyles(scene.nodes, scene.badges);
    this.floors.setFloors(scene.floors);
    this.rules.set(scene.rules);
    if (!this.threeD) this.relations.lines.renderOrder = scene.relationsBehind ? 1.5 : 3;
    this.writeGeometry();
    this.textDirty = true;
  }

  refreshText() {
    this.textDirty = true;
  }

  rectOf = (id: string): Placed | undefined => this.current.get(id);

  /** Height as drawn now: the layout's height scaled by how far into 3D the camera is. */
  zOf = (id: string): number => (this.current.get(id)?.z ?? 0) * this.spread;

  private threeD = false;

  /** Topics write depth so lines and lower floors hide behind them; then floors, lines, text. */
  set3D(on: boolean) {
    this.threeD = on;
    this.nodeMesh.setDepth(on, true, on ? 1 : 2);
    this.floors.setDepth(on, false, on ? 1.2 : 0);
    for (const m of [
      this.ribbons.mesh.material,
      this.relations.lines.material,
      this.rules.lines.material,
    ])
      setLineDepth(m, on);
    this.ribbons.mesh.renderOrder = on ? 1.4 : 1;
    this.relations.lines.renderOrder = on ? 1.5 : this.scene.relationsBehind ? 1.5 : 3;
    this.rules.lines.renderOrder = on ? 1.3 : 0;
  }

  /** 0 is flat, 1 is full 3D height. */
  setSpread(s: number) {
    if (s === this.spread) return;
    this.spread = s;
    this.writeGeometry();
    this.textDirty = true;
  }

  /** Hides what floats above this height, for diving down the depth stack. */
  setCut(z: number) {
    if (z === this.cut) return;
    const bucket = (v: number) => Math.round(v / 40);
    if (bucket(z) !== bucket(this.cut)) this.textDirty = true;
    this.cut = z;
    this.nodeMesh.setCut(z);
    this.floors.setCut(z);
  }

  /** Badge centre for a node in layout space, following any running tween. */
  badgeAt(id: string): [number, number] | null {
    const r = this.current.get(id);
    return r ? badgeCentre(r, this.badgeWidth.get(id)) : null;
  }

  /** Advances transitions and refreshes view-dependent state. Returns true while still animating. */
  frame(now: number, view: Viewport): boolean {
    let animating = false;
    if (this.tweenStart >= 0) {
      const t = Math.min(1, (now - this.tweenStart) / TWEEN_MS);
      const k = ease(t);
      for (const v of this.scene.nodes) {
        const a = this.from.get(v.id) ?? v.rect;
        const b = v.rect;
        const za = a.z ?? 0;
        const zb = b.z ?? 0;
        this.current.set(v.id, {
          ...b,
          x: a.x + (b.x - a.x) * k,
          y: a.y + (b.y - a.y) * k,
          z: za + (zb - za) * k,
        });
      }
      this.writeGeometry();
      this.textDirty = true;
      if (t >= 1) this.tweenStart = -1;
      else animating = true;
    }
    this.nodeMesh.setZoom(view.zoom);
    this.ribbons.setZoom(view.zoom);
    this.relations.setZoom(view.zoom);

    const far = !view.depth && tierOf(view.zoom) === "far";
    // Refresh text every 96 screen pixels of pan; the 160 px cull margin keeps edges filled meanwhile.
    const step = 96 / view.zoom;
    const key = view.depth
      ? "depth"
      : [
          far ? `far${view.zoom.toFixed(3)}` : "map",
          Math.round(view.minX / step),
          Math.round(view.minY / step),
          Math.round(view.maxX / step),
        ].join("|");
    if (this.textDirty || key !== this.lastView) {
      this.lastView = key;
      this.textDirty = false;
      this.text.update(this.textItems(view, far), view.zoom);
    }
    return animating;
  }

  private visible(r: Placed, view: Viewport) {
    if (view.depth) return (r.z ?? 0) * this.spread <= this.cut + 60;
    const m = 160 / view.zoom;
    return !(
      r.x > view.maxX + m ||
      r.x + r.w < view.minX - m ||
      r.y > view.maxY + m ||
      r.y + r.h < view.minY - m
    );
  }

  private textItems(view: Viewport, far: boolean): Item[] {
    const items: Item[] = [];
    const labels: Label[] = [];
    const boxes: ReturnType<typeof nodeBox>[] = [];
    for (const v of this.scene.nodes) {
      const r = this.current.get(v.id);
      if (!r || !this.visible(r, view)) continue;
      if (far) boxes.push(nodeBox(r, view.zoom, v.id));
      const z = (r.z ?? 0) * this.spread + (view.depth ? 0.6 : 0);
      nodeItems(v, r, view.depth ? Math.max(view.zoom, 1) : view.zoom).forEach((it, i) => {
        const item = { ...it, z, key: `${v.id}:${i}:${far ? "f" : "m"}` };
        if (far) labels.push({ item, priority: labelPriority(v, r), owner: v.id });
        else items.push(item);
      });
    }
    if (!far) for (const b of this.scene.badges) items.push(this.badgeItem(b));
    const m = 400 / view.zoom;
    const notes = this.scene.notes
      .filter((n) =>
        view.depth
          ? (n.z ?? 0) * this.spread <= this.cut + 60
          : n.y > view.minY - m && n.y < view.maxY + m,
      )
      .map(
        (n): Item => ({
          key: `note:${n.key}`,
          font: n.font,
          text: n.text,
          cut: n.cut,
          size: n.size,
          lineHeight: n.lineHeight ?? 1.3,
          align: n.anchorX,
          color: n.color,
          alpha: 1,
          x: n.x,
          y: n.y,
          z: (n.z ?? 0) * this.spread + 0.6,
          screenConstant: false,
          letterSpacing: 0,
          anchorX: n.anchorX,
          anchorY: "top",
          nudge: [0, 0],
        }),
      );
    return [...(far ? declutter(labels, view.zoom, boxes) : items), ...notes].flatMap(fadeEnd);
  }

  private badgeItem(b: Badge): Item {
    const [x, y] = this.badgeAt(b.id) ?? [b.x, b.y];
    return {
      key: `badge:${b.id}`,
      font: "sansMedium",
      text: b.label,
      size: b.size,
      lineHeight: 1,
      align: "center",
      color: b.colour,
      alpha: b.alpha,
      x,
      y,
      z: this.zOf(b.id) + 0.6,
      screenConstant: false,
      letterSpacing: 0,
      anchorX: "center",
      anchorY: "middle",
      nudge: [0, 0],
    };
  }

  private writeGeometry() {
    const { nodes, badges } = this.scene;
    const n = nodes.length + badges.length;
    const room = Math.max(n, this.scene.floors.length);
    if (this.rects.length < room * 4) {
      this.rects = new Float32Array(room * 4);
      this.zs = new Float32Array(room);
    }
    nodes.forEach((v, i) => {
      const r = this.current.get(v.id) ?? v.rect;
      this.rects.set([r.x, r.y, r.w, r.h], i * 4);
      this.zs[i] = (r.z ?? 0) * this.spread;
    });
    badges.forEach((b, j) => {
      const [x, y] = this.badgeAt(b.id) ?? [b.x, b.y];
      this.rects.set([x - b.hw, y - b.r, b.hw * 2, b.r * 2], (nodes.length + j) * 4);
      this.zs[nodes.length + j] = this.zOf(b.id);
    });
    this.nodeMesh.setRects(this.rects, this.zs, n);
    const floors = this.scene.floors;
    if (floors.length) {
      // Floors sit just under their topics so cards never fight them for depth.
      const fr = new Float32Array(floors.length * 4);
      const fz = new Float32Array(floors.length);
      floors.forEach((f, i) => {
        fr.set([f.x, f.y, f.w, f.h], i * 4);
        fz[i] = f.z * this.spread - 2;
      });
      this.floors.setRects(fr, fz, floors.length);
    }
    this.ribbons.set(this.scene.ribbons, this.rectOf, this.zOf);
    this.relations.set(this.scene.relations, this.rectOf, this.zOf);
  }

  textCount() {
    return this.text.count();
  }

  dispose() {
    this.text.dispose();
    this.nodeMesh.dispose();
    this.ribbons.dispose();
    this.relations.dispose();
    this.rules.dispose();
    this.floors.dispose();
  }
}

/** Selection first, then the centre and main topics, then by importance. */
function labelPriority(v: NodeVisual, r: Placed): number {
  if (v.selected) return 10;
  if (r.role === "central") return 9;
  if (r.role === "main") return 8;
  return v.importance;
}

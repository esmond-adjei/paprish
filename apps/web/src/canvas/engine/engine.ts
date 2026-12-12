import { Group } from "three";
import type { Placed } from "@/views/types";
import { declutter, type Label, nodeBox } from "../declutter";
import type { Palette } from "../palette";
import { type Badge, badgeCentre, type NodeVisual, type Scene } from "../scene";
import { tierOf } from "../tiers";
import { RelationMesh, RibbonMesh, RuleMesh } from "./edges";
import { NodeMesh } from "./nodes";
import { type Item, nodeItems, type Viewport } from "./text";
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
  private text: TextLayer;
  private scene: Scene = {
    nodes: [],
    badges: [],
    ribbons: [],
    relations: [],
    notes: [],
    rules: [],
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
    this.group.add(this.rules.lines, this.ribbons.mesh, this.nodeMesh.mesh, this.relations.lines);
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
    this.rules.set(scene.rules);
    this.relations.lines.renderOrder = scene.relationsBehind ? 1.5 : 3;
    this.writeGeometry();
    this.textDirty = true;
  }

  refreshText() {
    this.textDirty = true;
  }

  rectOf = (id: string): Placed | undefined => this.current.get(id);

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
        this.current.set(v.id, { ...b, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
      }
      this.writeGeometry();
      this.textDirty = true;
      if (t >= 1) this.tweenStart = -1;
      else animating = true;
    }
    this.nodeMesh.setZoom(view.zoom);
    this.ribbons.setZoom(view.zoom);
    this.relations.setZoom(view.zoom);

    const far = tierOf(view.zoom) === "far";
    // Refresh text every 96 screen pixels of pan; the 160 px cull margin keeps edges filled meanwhile.
    const step = 96 / view.zoom;
    const key = [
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
      nodeItems(v, r, view.zoom).forEach((it, i) => {
        const item = { ...it, key: `${v.id}:${i}:${far ? "f" : "m"}` };
        if (far) labels.push({ item, priority: labelPriority(v, r), owner: v.id });
        else items.push(item);
      });
    }
    if (!far) for (const b of this.scene.badges) items.push(this.badgeItem(b));
    const m = 400 / view.zoom;
    const notes = this.scene.notes
      .filter((n) => n.y > view.minY - m && n.y < view.maxY + m)
      .map(
        (n): Item => ({
          key: `note:${n.key}`,
          font: n.font,
          text: n.text,
          size: n.size,
          lineHeight: n.lineHeight ?? 1.3,
          align: n.anchorX,
          color: n.color,
          alpha: 1,
          x: n.x,
          y: n.y,
          screenConstant: false,
          letterSpacing: 0,
          anchorX: n.anchorX,
          anchorY: "top",
          nudge: [0, 0],
        }),
      );
    return [...(far ? declutter(labels, view.zoom, boxes) : items), ...notes];
  }

  private badgeItem(b: Badge): Item {
    const [x, y] = this.badgeAt(b.id) ?? [b.x, b.y];
    return {
      key: `badge:${b.id}`,
      font: "mono",
      text: b.label,
      size: b.size,
      lineHeight: 1,
      align: "center",
      color: b.colour,
      alpha: b.alpha,
      x,
      y,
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
    if (this.rects.length < n * 4) this.rects = new Float32Array(n * 4);
    nodes.forEach((v, i) => {
      const r = this.current.get(v.id) ?? v.rect;
      this.rects.set([r.x, r.y, r.w, r.h], i * 4);
    });
    badges.forEach((b, j) => {
      const [x, y] = this.badgeAt(b.id) ?? [b.x, b.y];
      this.rects.set([x - b.hw, y - b.r, b.hw * 2, b.r * 2], (nodes.length + j) * 4);
    });
    this.nodeMesh.setRects(this.rects, n);
    this.ribbons.set(this.scene.ribbons, this.rectOf);
    this.relations.set(this.scene.relations, this.rectOf);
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
  }
}

/** Selection first, then the centre and main topics, then by importance. */
function labelPriority(v: NodeVisual, r: Placed): number {
  if (v.selected) return 10;
  if (r.role === "central") return 9;
  if (r.role === "main") return 8;
  return v.importance;
}

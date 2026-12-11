import { Group } from "three";
import type { GraphIndex } from "@/lib/graph";
import { declutter, dotBox, type Label } from "../declutter";
import type { Palette } from "../palette";
import type { EdgeVisual, NodeVisual, Scene } from "../scene";
import { tierKey, tierOf } from "../tiers";
import { type Anchor, EdgeMesh } from "./edges";
import { DOT_SIZE_PX, NodeMesh } from "./nodes";
import { cardItems, type Item, type Viewport } from "./text";
import { TextLayer } from "./textLayer";

const TWEEN_MS = 240;

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Owns every GPU object for one paper. React hands it scenes; it draws them. */
export class Engine {
  readonly group = new Group();
  private nodeMesh = new NodeMesh();
  private edgeMesh = new EdgeMesh();
  private text: TextLayer;
  private visuals: NodeVisual[] = [];
  private edgeVisuals: EdgeVisual[] = [];
  private current = new Map<string, Anchor>();
  private from = new Map<string, Anchor>();
  private tweenStart = -1;
  private rects = new Float32Array(0);
  private lastView = "";
  private textDirty = true;
  private dots = false;

  constructor(
    private index: GraphIndex,
    onTextSynced: () => void,
  ) {
    this.group.add(this.edgeMesh.lines, this.nodeMesh.mesh);
    this.text = new TextLayer(this.group, onTextSynced);
  }

  setIndex(index: GraphIndex) {
    this.index = index;
  }

  setPalette(p: Palette) {
    this.nodeMesh.setPalette(p.accent, p.onAccent, p.icon);
    this.textDirty = true;
  }

  /** Styles always update; positions tween only when the layout itself changed. */
  setScene(scene: Scene, layoutChanged: boolean, animate: boolean, now: number) {
    if (layoutChanged) {
      const prev = this.current;
      this.from = new Map();
      const next = new Map<string, Anchor>();
      for (const v of scene.nodes) {
        const target = v.rect;
        let start = prev.get(v.id);
        if (!start && v.rect.parent) start = prev.get(v.rect.parent);
        const tween = animate && start !== undefined;
        this.from.set(v.id, tween && start ? { ...start, w: target.w } : target);
        next.set(v.id, tween && start ? { ...start, w: target.w } : { ...target });
      }
      this.current = next;
      this.tweenStart = animate ? now : -1;
    }
    this.visuals = scene.nodes;
    this.edgeVisuals = scene.edges;
    this.nodeMesh.setStyles(scene.nodes);
    this.writeGeometry();
    this.textDirty = true;
  }

  refreshText() {
    this.textDirty = true;
  }

  rectOf = (id: string): Anchor | undefined => this.current.get(id);

  /** Advances transitions and refreshes view-dependent state. Returns true while still animating. */
  frame(now: number, view: Viewport): boolean {
    let animating = false;
    if (this.tweenStart >= 0) {
      const t = Math.min(1, (now - this.tweenStart) / TWEEN_MS);
      const k = ease(t);
      for (const v of this.visuals) {
        const a = this.from.get(v.id) ?? v.rect;
        const b = v.rect;
        this.current.set(v.id, {
          x: a.x + (b.x - a.x) * k,
          y: a.y + (b.y - a.y) * k,
          w: b.w,
          h: a.h + (b.h - a.h) * k,
        });
      }
      this.writeGeometry();
      this.textDirty = true;
      if (t >= 1) this.tweenStart = -1;
      else animating = true;
    }

    const far = tierOf(view.zoom) === "far";
    if (far !== this.dots) {
      this.dots = far;
      this.writeGeometry();
    }
    this.nodeMesh.setView(view.zoom, far);
    this.edgeMesh.setZoom(view.zoom);

    // Refresh text every 96 screen pixels of pan; the 160 px cull margin keeps edges filled meanwhile.
    const step = 96 / view.zoom;
    const key = [
      tierKey(view.zoom),
      Math.round(view.minX / step),
      Math.round(view.minY / step),
      Math.round(view.maxX / step),
      far ? view.zoom.toFixed(3) : "",
    ].join("|");
    if (this.textDirty || key !== this.lastView) {
      this.lastView = key;
      this.textDirty = false;
      this.text.update(this.textItems(view), view.zoom);
    }
    return animating;
  }

  private textItems(view: Viewport): Item[] {
    const margin = 160 / view.zoom;
    const far = tierOf(view.zoom) === "far";
    const items: Item[] = [];
    const labels: Label[] = [];
    const dots: ReturnType<typeof dotBox>[] = [];
    for (const v of this.visuals) {
      const r = this.current.get(v.id);
      if (!r) continue;
      if (r.x > view.maxX + margin || r.x + r.w < view.minX - margin) continue;
      if (r.y > view.maxY + margin || r.y + r.h < view.minY - margin) continue;
      if (far) dots.push(dotBox(r, view.zoom, DOT_SIZE_PX * (0.55 + 0.9 * v.importance), v.id));
      cardItems(v, r, this.index, view.zoom).forEach((it, i) => {
        const item = { ...it, key: `${v.id}:${i}:${it.font}` };
        if (far) labels.push({ item, priority: v.selected ? 2 : v.importance, owner: v.id });
        else items.push(item);
      });
    }
    return far ? declutter(labels, view.zoom, dots) : items;
  }

  private writeGeometry() {
    const n = this.visuals.length;
    if (this.rects.length < n * 4) this.rects = new Float32Array(n * 4);
    this.visuals.forEach((v, i) => {
      const r = this.current.get(v.id) ?? v.rect;
      this.rects[i * 4] = r.x;
      this.rects[i * 4 + 1] = r.y;
      this.rects[i * 4 + 2] = r.w;
      this.rects[i * 4 + 3] = r.h;
    });
    this.nodeMesh.setRects(this.rects, n);
    this.edgeMesh.set(this.edgeVisuals, this.rectOf, this.dots);
  }

  textCount() {
    return this.text.count();
  }

  dispose() {
    this.text.dispose();
    this.nodeMesh.dispose();
    this.edgeMesh.dispose();
  }
}

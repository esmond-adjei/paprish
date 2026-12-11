import type { Object3D } from "three";
import { FONTS, type FontId, type Item } from "./text";
import { createBatch, createText, type TroikaBatch, type TroikaText } from "./troika";

export class TextLayer {
  readonly root: Object3D;
  private batches: Record<FontId, TroikaBatch>;
  private live = new Map<
    string,
    { t: TroikaText; font: FontId; sig: string; screenConstant: boolean }
  >();

  constructor(root: Object3D, onSynced: () => void) {
    this.root = root;
    this.batches = {
      sans: createBatch(),
      sansMedium: createBatch(),
      mono: createBatch(),
      serif: createBatch(),
    };
    for (const [font, b] of Object.entries(this.batches) as [FontId, TroikaBatch][]) {
      b.font = FONTS[font];
      b.renderOrder = 3;
      b.frustumCulled = false;
      b.addEventListener("synccomplete" as never, onSynced);
      root.add(b);
    }
  }

  update(items: Item[], zoom: number) {
    const wanted = new Set<string>();
    for (const it of items) {
      wanted.add(it.key);
      const sig = `${it.text}|${it.size}|${it.maxWidth}|${it.lineHeight}|${it.letterSpacing}|${it.anchorX}|${it.anchorY}|${it.screenConstant}`;
      let entry = this.live.get(it.key);
      if (entry && entry.font !== it.font) {
        this.remove(it.key);
        entry = undefined;
      }
      if (!entry) {
        const t = createText();
        t.font = FONTS[it.font];
        t.overflowWrap = "break-word";
        this.batches[it.font].addText(t);
        entry = { t, font: it.font, sig: "", screenConstant: it.screenConstant };
        this.live.set(it.key, entry);
      }
      const t = entry.t;
      if (entry.sig !== sig) {
        t.text = it.text;
        t.fontSize = it.size;
        t.maxWidth = it.screenConstant ? 1e5 : it.maxWidth;
        t.lineHeight = it.lineHeight;
        t.letterSpacing = it.letterSpacing;
        t.anchorX = it.anchorX;
        t.anchorY = it.anchorY;
        t.clipRect = it.screenConstant
          ? null
          : [0, -it.size * it.lineHeight * it.maxLines - 1, it.maxWidth + 2, 2];
        entry.sig = sig;
      }
      t.color = it.color;
      t.fillOpacity = it.alpha;
      entry.screenConstant = it.screenConstant;
      t.position.set(it.x, -it.y, 0);
      if (it.screenConstant) {
        t.scale.setScalar(1 / zoom);
        t.position.x += it.nudge[0] / zoom;
        t.position.y += it.nudge[1] / zoom;
      } else {
        t.scale.setScalar(1);
      }
    }
    for (const key of [...this.live.keys()]) if (!wanted.has(key)) this.remove(key);
    for (const b of Object.values(this.batches)) b.sync();
  }

  count() {
    return this.live.size;
  }

  private remove(key: string) {
    const entry = this.live.get(key);
    if (!entry) return;
    this.batches[entry.font].removeText(entry.t);
    entry.t.dispose();
    this.live.delete(key);
  }

  dispose() {
    for (const key of [...this.live.keys()]) this.remove(key);
    for (const b of Object.values(this.batches)) {
      this.root.remove(b);
      b.dispose();
    }
  }
}

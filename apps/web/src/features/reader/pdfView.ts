import type { PDFDocumentProxy } from "pdfjs-dist";
import type { EventBus, PDFViewer } from "pdfjs-dist/web/pdf_viewer.mjs";
import { escaped, type MarginAsk } from "@/lib/cards";
import type { BBox, Term } from "@/types/library";
import { inside, mergeLines, type Rect, toBoxes } from "./geometry";
import type { Mark } from "./highlights";
import { firstUses, type TermHit } from "./terms";
import { pdfWorker, takePdf } from "./warm";

interface PageView {
  div: HTMLDivElement;
  viewport: { width: number; scale: number };
}

export interface Selected {
  quote: string;
  boxes: BBox[];
  /** Where the selection ends on screen. */
  x: number;
  y: number;
}

export interface Spot {
  page: number;
  x: number;
  y: number;
}

export interface FindState {
  current: number;
  total: number;
  pending: boolean;
}

export interface ViewEvents {
  onPage: (page: number) => void;
  onScale: (percent: number) => void;
  onFind: (state: FindState) => void;
  onMoved: (fraction: number) => void;
  onAsk: (id: string, x: number, y: number) => void;
}

const FLASH_MS = 2000;
/** Longest a smooth scroll is waited for before the passage lights up anyway. */
const SETTLE_MS = 900;

/** Least distance between two questions in the same margin, in points. */
const ASK_GAP = 20;

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 6;
const WHEEL_STEP = 1.1;
// The page is stretched at once and drawn sharp again once the pinch pauses.
const REDRAW_MS = 300;

/** Wraps the pdf.js viewer: pages, zoom, find, and a layer of marks under the text of each page. */
export class PdfView {
  readonly doc: PDFDocumentProxy;
  private readonly viewer: PDFViewer;
  private readonly bus: EventBus;
  private readonly container: HTMLDivElement;
  private readonly onAsk: ViewEvents["onAsk"];
  private readonly stop = new AbortController();
  private readonly layers = new Map<number, HTMLDivElement>();
  private readonly askLayers = new Map<number, HTMLDivElement>();
  private asks: MarginAsk[] = [];
  private readonly inked = new Map<string, BBox[]>();
  private marks: Mark[] = [];
  private active: string | null = null;
  private focused: BBox[] = [];
  private spoken: BBox[] = [];
  private focusTimer = 0;
  private settle: (() => void) | null = null;
  private terms: Term[] = [];
  private notHere: BBox[] = [];
  private readonly termUses = new Map<number, { term: Term; boxes: BBox[] }[]>();

  private constructor(
    doc: PDFDocumentProxy,
    viewer: PDFViewer,
    bus: EventBus,
    container: HTMLDivElement,
    events: ViewEvents,
  ) {
    this.doc = doc;
    this.viewer = viewer;
    this.bus = bus;
    this.container = container;
    this.onAsk = events.onAsk;
    const signal = this.stop.signal;
    const on = <T>(name: string, fn: (e: T) => void) =>
      bus.on(name, fn as (e: object) => void, { signal } as never);
    on<{ pageNumber: number }>("pagechanging", (e) => events.onPage(e.pageNumber));
    // Term boxes stay in PDF units: pdf.js rescales a text layer without redrawing it, so it is never measured again.
    on<{ scale: number }>("scalechanging", (e) => events.onScale(Math.round(e.scale * 100)));
    // pdf.js drops everything inside a page when it draws it again.
    on<{ pageNumber: number }>("pagerendered", (e) => {
      this.draw(e.pageNumber);
      this.timeFocus(e.pageNumber);
    });
    on<{ pageNumber: number }>("textlayerrendered", (e) => {
      this.readTerms(e.pageNumber);
      this.readInk(e.pageNumber);
      this.draw(e.pageNumber);
      this.timeFocus(e.pageNumber);
    });
    const found =
      (pending: boolean) => (e: { matchesCount?: Partial<FindState>; state?: number }) =>
        events.onFind({
          current: e.matchesCount?.current ?? 0,
          total: e.matchesCount?.total ?? 0,
          pending: pending && e.state === 3,
        });
    on("updatefindmatchescount", found(false));
    on("updatefindcontrolstate", found(true));
    container.addEventListener(
      "scroll",
      () => events.onMoved(container.scrollTop / Math.max(1, container.scrollHeight)),
      { signal, passive: true },
    );
    // A trackpad pinch is a wheel event with ctrlKey but no key down; both it and Ctrl+wheel zoom the PDF, not the page.
    let ctrlHeld = false;
    const held = (e: KeyboardEvent) => {
      ctrlHeld = e.ctrlKey || e.metaKey;
    };
    window.addEventListener("keydown", held, { signal });
    window.addEventListener("keyup", held, { signal });
    window.addEventListener("blur", () => (ctrlHeld = false), { signal });
    let pending = 1;
    container.addEventListener(
      "wheel",
      (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        const pinch = !ctrlHeld && e.deltaMode === WheelEvent.DOM_DELTA_PIXEL;
        pending *= pinch ? Math.exp(-e.deltaY / 100) : WHEEL_STEP ** -Math.sign(e.deltaY);
        const scale = viewer.currentScale;
        const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale * pending));
        // pdf.js rounds each change to 1%, so a slow pinch adds up here until it moves the page.
        if (Math.abs(next - scale) < 0.01) return;
        pending = 1;
        viewer.updateScale({
          scaleFactor: next / scale,
          drawingDelay: REDRAW_MS,
          origin: [e.clientX, e.clientY],
        } as never);
      },
      { signal, passive: false },
    );
    container.addEventListener(
      "keydown",
      (e) => {
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
        if (e.key === "=" || e.key === "+") this.zoom(1);
        else if (e.key === "-") this.zoom(-1);
        else if (e.key === "0") this.fit("page-width");
        else return;
        e.preventDefault();
      },
      { signal },
    );
    let width = container.clientWidth;
    const resize = new ResizeObserver(() => {
      if (container.clientWidth === width || !container.clientWidth) return;
      width = container.clientWidth;
      const value = viewer.currentScaleValue;
      if (Number.isNaN(Number(value))) viewer.currentScaleValue = value;
    });
    resize.observe(container);
    signal.addEventListener("abort", () => resize.disconnect());
  }

  static async open(
    url: string,
    container: HTMLDivElement,
    events: ViewEvents,
    start: number,
    signal: AbortSignal,
  ): Promise<PdfView | null> {
    // The viewer module reads the library from a global that the first import sets.
    const pdfjs = await import("pdfjs-dist");
    const web = await import("pdfjs-dist/web/pdf_viewer.mjs");
    const [worker, data] = await Promise.all([pdfWorker(), takePdf(url)]);
    if (signal.aborted) return null;
    const task = pdfjs.getDocument({
      ...(data ? { data } : { url }),
      worker,
      cMapUrl: "/pdfjs/cmaps/",
      standardFontDataUrl: "/pdfjs/standard_fonts/",
      wasmUrl: "/pdfjs/wasm/",
      iccUrl: "/pdfjs/iccs/",
      enableHWA: true,
    });
    signal.addEventListener("abort", () => task.destroy());
    const doc = await task.promise;
    if (signal.aborted) return null;

    const bus = new web.EventBus();
    const links = new web.PDFLinkService({
      eventBus: bus,
      externalLinkTarget: web.LinkTarget.BLANK,
    });
    const find = new web.PDFFindController({ eventBus: bus, linkService: links });
    const viewer = new web.PDFViewer({
      container,
      eventBus: bus,
      linkService: links,
      findController: find,
      removePageBorders: true,
      annotationEditorMode: pdfjs.AnnotationEditorType.DISABLE,
    } as never);
    links.setViewer(viewer);
    const view = new PdfView(doc, viewer, bus, container, events);
    await new Promise<void>((done) => {
      bus.on("pagesinit", () => done(), { once: true } as never);
      signal.addEventListener("abort", () => done());
      viewer.setDocument(doc);
      links.setDocument(doc, null);
    });
    if (signal.aborted) return view;
    viewer.currentScaleValue = "page-width";
    if (start > 0) {
      await laidOut(container, signal);
      container.scrollTop = start * container.scrollHeight;
    }
    return view;
  }

  close() {
    this.stop.abort();
    this.viewer.setDocument(null as never);
    this.doc.loadingTask.destroy();
  }

  private page(n: number): PageView | undefined {
    return this.viewer.getPageView(n - 1) as PageView | undefined;
  }

  goToPage(n: number) {
    this.viewer.currentPageNumber = Math.min(this.doc.numPages, Math.max(1, n));
  }

  zoom(direction: 1 | -1) {
    if (direction > 0) this.viewer.increaseScale();
    else this.viewer.decreaseScale();
  }

  fit(value: "page-width" | "page-fit") {
    this.viewer.currentScaleValue = value;
  }

  actualSize() {
    this.viewer.currentScale = 1;
  }

  /** Two pages side by side, odd pages on the left as in print. */
  spread(on: boolean) {
    const mode = on ? 1 : 0;
    if (this.viewer.spreadMode === mode) return;
    const page = this.viewer.currentPageNumber;
    const fitted = this.viewer.currentScaleValue;
    this.viewer.spreadMode = mode;
    if (Number.isNaN(Number(fitted))) this.viewer.currentScaleValue = fitted;
    this.viewer.currentPageNumber = page;
  }

  find(query: string, opts: { again?: boolean; back?: boolean } = {}) {
    this.bus.dispatch("find", {
      source: this,
      type: opts.again ? "again" : "",
      query,
      caseSensitive: false,
      entireWord: false,
      highlightAll: true,
      findPrevious: Boolean(opts.back),
      matchDiacritics: false,
    } as never);
  }

  endFind() {
    this.bus.dispatch("findbarclose", { source: this } as never);
  }

  /** Scrolls a place on a page to the upper third of the view; false when it is there already. */
  goTo(page: number, y: number): boolean {
    const p = this.page(page);
    if (!p) return false;
    const el = this.container;
    const top = p.div.offsetTop + y * p.viewport.scale - el.clientHeight * 0.3;
    const reachable = Math.max(0, Math.min(top, el.scrollHeight - el.clientHeight));
    if (Math.abs(reachable - el.scrollTop) < 2) return false;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top, behavior: still ? "auto" : "smooth" });
    return true;
  }

  /** Scrolls to a passage, then lights it up once the scroll has settled, so the light is seen whole. */
  reveal(boxes: BBox[]) {
    const first = boxes[0];
    if (!first) return;
    this.settle?.();
    if (!this.goTo(first.page, first.y0)) {
      this.focus(boxes);
      return;
    }
    const el = this.container;
    let timer = 0;
    const done = () => {
      el.removeEventListener("scrollend", light);
      window.clearTimeout(timer);
      this.settle = null;
    };
    const light = () => {
      done();
      this.focus(boxes);
    };
    el.addEventListener("scrollend", light);
    timer = window.setTimeout(light, SETTLE_MS);
    this.settle = done;
  }

  /** The place at the top of the view, where reading from here should start. */
  topSpot(): { page: number; y: number } {
    const top = this.container.scrollTop;
    for (let n = 1; n <= this.doc.numPages; n++) {
      const p = this.page(n);
      if (p && p.div.offsetTop + p.div.offsetHeight > top)
        return { page: n, y: Math.max(0, (top - p.div.offsetTop) / p.viewport.scale) };
    }
    return { page: 1, y: 0 };
  }

  /** Whether any of the boxes is at least partly on screen. */
  shows(boxes: BBox[]): boolean {
    const top = this.container.scrollTop;
    const bottom = top + this.container.clientHeight;
    return boxes.some((b) => {
      const p = this.page(b.page);
      if (!p) return false;
      const y0 = p.div.offsetTop + b.y0 * p.viewport.scale;
      const y1 = p.div.offsetTop + b.y1 * p.viewport.scale;
      return y1 > top && y0 < bottom;
    });
  }

  /** Marks the sentence being read aloud until another replaces it. */
  setSpoken(boxes: BBox[]) {
    const pages = new Set([...this.spoken, ...boxes].map((b) => b.page));
    this.spoken = boxes;
    for (const n of pages) this.draw(n);
  }

  setMarks(marks: Mark[], active: string | null) {
    this.marks = marks;
    this.active = active;
    for (const n of this.layers.keys()) this.draw(n);
  }

  /** Underlines the first use of each term on every page, except inside `notHere` (the reference list). */
  setTerms(terms: Term[], notHere: BBox[]) {
    this.terms = terms;
    this.notHere = notHere;
    this.termUses.clear();
    for (const n of this.layers.keys()) {
      this.readTerms(n);
      this.draw(n);
    }
  }

  termAt(s: Spot): Term | null {
    const uses = this.termUses.get(s.page) ?? [];
    return uses.find((u) => u.boxes.some((b) => inside(b, s.page, s.x, s.y)))?.term ?? null;
  }

  /** Questions beside their passages, with the words they ask for inked out. */
  setAsks(asks: MarginAsk[]) {
    this.asks = asks;
    for (const n of this.layers.keys()) {
      this.readInk(n);
      this.draw(n);
    }
  }

  private readInk(n: number) {
    const wanted = this.asks.filter((a) => a.page === n && a.ink && !this.inked.has(a.id));
    if (!wanted.length) return;
    const read = this.pageText(n);
    for (const a of wanted) {
      if (a.ink === "all") {
        this.inked.set(a.id, a.boxes);
        continue;
      }
      if (!read || !a.ink) continue;
      // A line break in the PDF may fall between any two words, or inside a hyphenated one.
      const words = a.ink.split(/\s+/).map((w) => [...w].map(escaped).join("(?:-?\\s+)?"));
      for (const hit of read.text.matchAll(new RegExp(words.join("\\s*"), "g"))) {
        const boxes = read.boxesOf({ start: hit.index, end: hit.index + hit[0].length });
        const here = (b: BBox) =>
          a.boxes.some((s) => inside(s, b.page, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2));
        if (!boxes.length || !boxes.every(here)) continue;
        this.inked.set(a.id, boxes);
        break;
      }
    }
  }

  /** A page's words as one text, and where any stretch of it sits on the page. */
  private pageText(n: number) {
    const p = this.page(n);
    const layer = p?.div.querySelector(".textLayer");
    if (!p || !layer) return null;
    const parts: { node: Node; start: number }[] = [];
    let text = "";
    const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node instanceof HTMLBRElement) text += " ";
      else if (node.nodeType === Node.TEXT_NODE) {
        parts.push({ node, start: text.length });
        text += node.textContent ?? "";
      }
    }
    if (!text) return null;
    const frame = p.div.getBoundingClientRect();
    const boxesOf = (hit: Pick<TermHit, "start" | "end">) => {
      const rects: Rect[] = [];
      for (const { node, start } of parts) {
        const from = Math.max(hit.start - start, 0);
        const to = Math.min(hit.end - start, node.textContent?.length ?? 0);
        if (from >= to) continue;
        const range = document.createRange();
        range.setStart(node, from);
        range.setEnd(node, to);
        rects.push(...range.getClientRects());
      }
      return mergeLines(toBoxes(rects, n, frame, p.viewport.scale));
    };
    return { text, boxesOf };
  }

  private readTerms(n: number) {
    if (!this.terms.length || this.termUses.has(n)) return;
    const read = this.pageText(n);
    if (!read) return;
    const { text, boxesOf } = read;
    const banned = (b: BBox) =>
      this.notHere.some((x) => inside(x, n, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2));
    const hits = firstUses(text, this.terms, (hit) => boxesOf(hit).some(banned));
    const uses = hits.flatMap((hit) => {
      const term = this.terms[hit.term];
      return term ? [{ term, boxes: boxesOf(hit) }] : [];
    });
    // pdf.js hides a text layer while drawing it; measured then, it has text but no boxes. Try at the next draw.
    if (uses.some((u) => !u.boxes.length)) return;
    this.termUses.set(n, uses);
  }

  /** Lights up a passage for a moment, so the eye finds what a link pointed at. */
  focus(boxes: BBox[]) {
    this.focused = boxes;
    window.clearTimeout(this.focusTimer);
    for (const n of this.layers.keys()) this.draw(n);
    const first = boxes[0]?.page;
    if (first && this.layers.get(first)?.isConnected) this.timeFocus(first);
  }

  /** The light's time starts when its page is drawn; a slow page would otherwise appear after it has gone. */
  private timeFocus(page: number) {
    if (this.focused[0]?.page !== page) return;
    window.clearTimeout(this.focusTimer);
    this.focusTimer = window.setTimeout(() => {
      this.focused = [];
      for (const n of this.layers.keys()) this.draw(n);
    }, FLASH_MS);
  }

  private draw(n: number) {
    const p = this.page(n);
    const canvas = p?.div.querySelector(".canvasWrapper");
    if (!p || !canvas) return;
    let layer = this.layers.get(n);
    if (!layer) {
      layer = document.createElement("div");
      layer.className = "mark-layer";
      this.layers.set(n, layer);
    }
    const cells: HTMLElement[] = [];
    const place = (b: BBox) =>
      `left:calc(${b.x0}px*var(--mark-scale));top:calc(${b.y0}px*var(--mark-scale));width:calc(${b.x1 - b.x0}px*var(--mark-scale));height:calc(${b.y1 - b.y0}px*var(--mark-scale));`;
    // Later marks cover earlier ones: important topics, then the reader's own, then the open one.
    const rank = (m: Mark) => (m.id === this.active ? 3 : m.kind === "own" ? 2 : m.importance);
    for (const m of [...this.marks].sort((a, b) => rank(a) - rank(b))) {
      for (const b of m.boxes) {
        if (b.page !== n) continue;
        const el = document.createElement("div");
        const active = m.id === this.active;
        el.className = `mark mark-${m.kind}${active ? " mark-active" : ""}`;
        el.dataset.mark = m.id;
        el.style.cssText = `${place(b)}--mark:${m.colour};--edge:${m.edge}`;
        cells.push(el);
      }
    }
    for (const b of this.focused) {
      if (b.page !== n) continue;
      const el = document.createElement("div");
      el.className = "mark-focus";
      el.style.cssText = place(b);
      cells.push(el);
    }
    for (const b of this.spoken) {
      if (b.page !== n) continue;
      const el = document.createElement("div");
      el.className = "mark-spoken";
      el.style.cssText = place(b);
      cells.push(el);
    }
    for (const use of this.termUses.get(n) ?? []) {
      for (const b of use.boxes) {
        const el = document.createElement("div");
        el.className = "term-line";
        el.style.cssText = place(b);
        cells.push(el);
      }
    }
    for (const a of this.asks) {
      for (const b of this.inked.get(a.id) ?? []) {
        if (b.page !== n) continue;
        const el = document.createElement("div");
        el.className = "mark-ink";
        el.style.cssText = place(b);
        cells.push(el);
      }
    }
    // pdf.js updates this the moment a zoom starts, before it draws the page again, so marks follow a pinch.
    layer.style.setProperty("--mark-scale", "var(--total-scale-factor)");
    layer.replaceChildren(...cells);
    if (layer.previousElementSibling !== canvas) canvas.after(layer);
    this.drawAsks(n, p);
  }

  private drawAsks(n: number, p: PageView) {
    const here = this.asks
      .filter((a) => a.page === n && a.boxes.some((b) => b.page === n))
      .sort((a, b) => (a.boxes[0]?.y0 ?? 0) - (b.boxes[0]?.y0 ?? 0));
    let layer = this.askLayers.get(n);
    if (!layer) {
      if (!here.length) return;
      layer = document.createElement("div");
      layer.className = "ask-layer";
      // The reader would take a press here for one on the page's text.
      layer.addEventListener("pointerup", (e) => e.stopPropagation());
      this.askLayers.set(n, layer);
    }
    const wide = p.viewport.width / p.viewport.scale;
    const last = { left: -ASK_GAP, right: -ASK_GAP };
    const buttons = here.map((a) => {
      const boxes = a.boxes.filter((b) => b.page === n);
      const x0 = Math.min(...boxes.map((b) => b.x0));
      const side = x0 < wide / 2 ? "left" : "right";
      const y = Math.max(boxes[0]?.y0 ?? 0, last[side] + ASK_GAP);
      last[side] = y;
      const x = side === "left" ? x0 - 12 : Math.max(...boxes.map((b) => b.x1)) + 12;
      const el = document.createElement("button");
      el.type = "button";
      el.className = "ask-mark";
      el.dataset.ask = a.id;
      el.textContent = "?";
      el.title = a.label;
      el.setAttribute("aria-label", `${a.label}: answer this question`);
      el.style.cssText = `left:calc(${x}px*var(--mark-scale));top:calc(${y}px*var(--mark-scale));`;
      el.addEventListener("click", () => {
        const r = el.getBoundingClientRect();
        this.onAsk(a.id, r.left + r.width / 2, r.bottom);
      });
      return el;
    });
    layer.style.setProperty("--mark-scale", "var(--total-scale-factor)");
    layer.replaceChildren(...buttons);
    if (layer.parentElement !== p.div) p.div.append(layer);
  }

  /** The place on a page under a pointer. */
  spotAt(clientX: number, clientY: number, target: EventTarget | null): Spot | null {
    const div = target instanceof Element ? target.closest<HTMLElement>(".page") : null;
    const n = Number(div?.dataset.pageNumber);
    const p = n ? this.page(n) : undefined;
    if (!div || !p) return null;
    const r = div.getBoundingClientRect();
    return {
      page: n,
      x: (clientX - r.left) / p.viewport.scale,
      y: (clientY - r.top) / p.viewport.scale,
    };
  }

  /** Marks under a spot, the reader's own first, then the most specific. */
  marksAt(s: Spot): Mark[] {
    const area = (m: Mark) => m.boxes.reduce((t, b) => t + (b.x1 - b.x0) * (b.y1 - b.y0), 0);
    return this.marks
      .filter((m) => m.boxes.some((b) => inside(b, s.page, s.x, s.y)))
      .sort((a, b) => (a.kind === b.kind ? area(a) - area(b) : a.kind === "own" ? -1 : 1));
  }

  /** The current text selection, when it lies inside this document. */
  selection(): Selected | null {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    if (!this.container.contains(range.commonAncestorContainer)) return null;
    const quote = sel.toString().replace(/\s+/g, " ").trim();
    if (!quote) return null;

    const rects: Rect[] = [];
    const walker = document.createTreeWalker(
      range.commonAncestorContainer,
      NodeFilter.SHOW_TEXT,
      null,
    );
    const add = (node: Node) => {
      if (!range.intersectsNode(node) || !node.parentElement?.closest(".textLayer")) return;
      const part = document.createRange();
      part.selectNodeContents(node);
      if (node === range.startContainer) part.setStart(node, range.startOffset);
      if (node === range.endContainer) part.setEnd(node, range.endOffset);
      rects.push(...part.getClientRects());
    };
    if (range.commonAncestorContainer.nodeType === Node.TEXT_NODE) {
      add(range.commonAncestorContainer);
    } else while (walker.nextNode()) add(walker.currentNode);

    const boxes: BBox[] = [];
    for (let n = 1; n <= this.doc.numPages; n++) {
      const p = this.page(n);
      if (!p) continue;
      const frame = p.div.getBoundingClientRect();
      const here = rects.filter((r) => {
        const y = (r.top + r.bottom) / 2;
        return y >= frame.top && y < frame.bottom;
      });
      if (here.length) boxes.push(...toBoxes(here, n, frame, p.viewport.scale));
    }
    const last = rects.at(-1);
    if (!boxes.length || !last) return null;
    return { quote, boxes: mergeLines(boxes), x: last.right, y: last.bottom };
  }
}

/** Resolves once the container has a height and pages taller than it, so a scroll position sticks. */
function laidOut(container: HTMLElement, signal: AbortSignal): Promise<void> {
  const ready = () => container.clientHeight > 0 && container.scrollHeight > container.clientHeight;
  return new Promise((done) => {
    const check = () => {
      if (signal.aborted || ready()) done();
      else requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  });
}

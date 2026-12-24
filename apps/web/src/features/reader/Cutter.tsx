"use client";

import {
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { isElement } from "./geometry";

/** The longest side sent to a model; larger pictures cost time and add little. */
const LONGEST = 1600;
const SMALLEST = 12;

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const ordered = (b: Box): Box => ({
  x0: Math.min(b.x0, b.x1),
  y0: Math.min(b.y0, b.y1),
  x1: Math.max(b.x0, b.x1),
  y1: Math.max(b.y0, b.y1),
});

/** The part of a rendered page inside a box in client pixels, as a PNG data URL. */
export function cutOut(box: Box, home: Document): { image: string; page: number } | null {
  const b = ordered(box);
  const page = home
    .elementsFromPoint((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2)
    .find((e): e is HTMLElement => isElement(e) && e.classList.contains("page"));
  const canvas = page?.querySelector("canvas");
  if (!page || !canvas) return null;
  const r = canvas.getBoundingClientRect();
  const left = Math.max(b.x0, r.left);
  const top = Math.max(b.y0, r.top);
  const width = Math.min(b.x1, r.right) - left;
  const height = Math.min(b.y1, r.bottom) - top;
  if (width < SMALLEST || height < SMALLEST) return null;
  // Canvas pixels are the page's own colours: the dark and sepia themes are only a CSS filter.
  const scale = canvas.width / r.width;
  const fit = Math.min(1, LONGEST / (Math.max(width, height) * scale));
  const out = document.createElement("canvas");
  out.width = Math.round(width * scale * fit);
  out.height = Math.round(height * scale * fit);
  out
    .getContext("2d")
    ?.drawImage(
      canvas,
      (left - r.left) * scale,
      (top - r.top) * scale,
      width * scale,
      height * scale,
      0,
      0,
      out.width,
      out.height,
    );
  return { image: out.toDataURL("image/png"), page: Number(page.dataset.pageNumber) };
}

/** Covers the pages while the reader drags a box around a figure, table or equation. */
export function Cutter({
  scroller,
  onCut,
  onCancel,
}: {
  scroller: RefObject<HTMLDivElement | null>;
  onCut: (image: string, page: number, box: Box) => void;
  onCancel: () => void;
}) {
  const [box, setBox] = useState<Box | null>(null);
  const [origin, setOrigin] = useState({ x: 0, y: 0 });
  const cover = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const win = cover.current?.ownerDocument.defaultView ?? window;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    win.addEventListener("keydown", onKey);
    return () => win.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const at = (e: ReactPointerEvent) => ({ x: e.clientX, y: e.clientY });
  const shown = box && ordered(box);
  return (
    <div
      ref={cover}
      role="presentation"
      data-testid="cutter"
      className="absolute inset-0 z-10 cursor-crosshair touch-none select-none"
      onWheel={(e) => scroller.current?.scrollBy(e.deltaX, e.deltaY)}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const r = e.currentTarget.getBoundingClientRect();
        setOrigin({ x: r.left, y: r.top });
        const { x, y } = at(e);
        setBox({ x0: x, y0: y, x1: x, y1: y });
      }}
      onPointerMove={(e) => box && setBox({ ...box, x1: e.clientX, y1: e.clientY })}
      onPointerUp={(e) => {
        if (!box) return;
        setBox(null);
        // The box is measured with this cover out of the way, so the page beneath can be found.
        e.currentTarget.style.pointerEvents = "none";
        const drawn = ordered({ ...box, x1: e.clientX, y1: e.clientY });
        const cut = cutOut(drawn, e.currentTarget.ownerDocument);
        e.currentTarget.style.pointerEvents = "";
        if (cut) onCut(cut.image, cut.page, drawn);
      }}
    >
      {shown && (
        <div
          className="pointer-events-none absolute rounded-xs border-2 border-accent bg-accent/10"
          style={{
            left: shown.x0 - origin.x,
            top: shown.y0 - origin.y,
            width: shown.x1 - shown.x0,
            height: shown.y1 - shown.y0,
          }}
        />
      )}
    </div>
  );
}

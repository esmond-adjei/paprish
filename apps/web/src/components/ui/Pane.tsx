"use client";

import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

const STEP = 16;

export interface PaneProps {
  label: string;
  width: number;
  onWidth: (width: number) => void;
  min?: number;
  max?: number;
  /** The side the drag handle sits on, facing the rest of the layout. */
  edge: "left" | "right";
  open?: boolean;
  /** Offers the drag handle; off while the pane is shown elsewhere or only to assistive tech. */
  resizable?: boolean;
  className?: string;
  children: ReactNode;
}

/** A side pane that slides open and shut and resizes by drag or arrow keys on its edge. */
export function Pane({
  label,
  width,
  onWidth,
  min = 200,
  max = 560,
  edge,
  open = true,
  resizable = true,
  className = "",
  children,
}: PaneProps) {
  const [dragging, setDragging] = useState(false);
  const start = useRef({ x: 0, width });
  const clamp = (w: number) => Math.round(Math.min(max, Math.max(min, w)));
  const sign = edge === "right" ? 1 : -1;

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, width };
    setDragging(true);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (dragging) onWidth(clamp(start.current.width + sign * (e.clientX - start.current.x)));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowRight: STEP, ArrowLeft: -STEP }[e.key];
    if (step) {
      e.preventDefault();
      onWidth(clamp(width + sign * step));
    } else if (e.key === "Home") onWidth(min);
    else if (e.key === "End") onWidth(max);
  };

  return (
    <div
      inert={!open}
      style={{ width: open ? width : 0 }}
      className={`relative shrink-0 overflow-hidden ${dragging ? "" : "transition-[width] duration-200 ease-(--ease)"}`}
    >
      <div style={{ width }} className={`flex h-full min-h-0 flex-col ${className}`}>
        {children}
      </div>
      {open && resizable && (
        // biome-ignore lint/a11y/useSemanticElements: an hr cannot take focus or be dragged
        <div
          role="separator"
          aria-label={`Resize ${label}`}
          aria-orientation="vertical"
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={width}
          tabIndex={0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={() => setDragging(false)}
          onKeyDown={onKeyDown}
          onDoubleClick={() => onWidth(clamp((min + max) / 2))}
          className={`group absolute inset-y-0 z-10 w-2 cursor-col-resize touch-none ${edge === "right" ? "right-0" : "left-0"}`}
        >
          <span
            className={`absolute inset-y-0 w-px transition-colors duration-150 group-hover:w-0.5 group-hover:bg-accent group-focus-visible:bg-accent ${
              dragging ? "w-0.5 bg-accent" : "bg-line"
            } ${edge === "right" ? "right-0" : "left-0"}`}
          />
        </div>
      )}
    </div>
  );
}

/** A pane width kept across visits. */
export function useStoredWidth(key: string, initial: number) {
  const [width, setWidth] = useState(initial);
  const store = `paprish.pane.${key}`;
  useEffect(() => {
    const saved = Number(localStorage.getItem(store));
    if (saved > 0) setWidth(saved);
  }, [store]);
  const set = useCallback(
    (w: number) => {
      setWidth(w);
      localStorage.setItem(store, String(w));
    },
    [store],
  );
  return [width, set] as const;
}

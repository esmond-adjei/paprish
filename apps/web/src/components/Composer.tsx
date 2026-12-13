"use client";

import { ArrowUp, Square } from "lucide-react";
import { type PointerEvent, type RefObject, useRef, useState } from "react";
import { Dictate } from "@/components/Dictate";
import { IconButton } from "@/components/ui/IconButton";

const STEP = 24;
const MAX = 0.6;

/** One line with its send button; grows with the text up to a cap, then scrolls, and can be dragged taller. */
export function Composer({
  value,
  placeholder,
  busy,
  canStop = true,
  inputRef,
  onChange,
  onSend,
  onStop,
  onDictate,
  talk = false,
}: {
  value: string;
  placeholder: string;
  busy: boolean;
  canStop?: boolean;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  onChange: (text: string) => void;
  onSend: () => void;
  onStop: () => void;
  /** Called when the person starts speaking the question instead of typing it. */
  onDictate?: () => void;
  /** Offer a hands-free conversation that sends each spoken question by itself. */
  talk?: boolean;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  // The least height the reader dragged to; the box still grows with the text past it.
  const [height, setHeight] = useState<number | null>(null);
  const drag = useRef<{ y: number; from: number } | null>(null);

  const limit = (h: number) => {
    const least = box.current ? Number.parseFloat(getComputedStyle(box.current).minHeight) : 0;
    return Math.round(Math.min(Math.max(h, least), window.innerHeight * MAX));
  };
  const start = (e: PointerEvent<HTMLDivElement>) => {
    if (!box.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, from: box.current.offsetHeight };
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current) setHeight(limit(drag.current.from + drag.current.y - e.clientY));
  };
  const now = () => height ?? box.current?.offsetHeight ?? 0;

  return (
    <div className="relative flex items-end rounded-md border border-edge bg-surface focus-within:border-accent">
      {/* biome-ignore lint/a11y/useSemanticElements: a focusable separator is the ARIA pattern for a resize handle */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize the question box"
        aria-valuenow={Math.round(now())}
        tabIndex={0}
        title="Drag to resize, double-click to reset"
        className="group/grip absolute -top-2 left-1/2 z-1 flex h-4 w-12 -translate-x-1/2 cursor-ns-resize touch-none items-center justify-center outline-none"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={() => {
          drag.current = null;
        }}
        onDoubleClick={() => setHeight(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            setHeight(limit(now() + (e.key === "ArrowUp" ? STEP : -STEP)));
          } else if (e.key === "Escape" || e.key === "Enter") {
            setHeight(null);
          }
        }}
      >
        <span className="h-1 w-8 bg-line-strong group-hover/grip:bg-accent group-focus-visible/grip:bg-accent group-active/grip:bg-accent" />
      </div>
      <textarea
        ref={(el) => {
          box.current = el;
          if (inputRef) inputRef.current = el;
        }}
        value={value}
        rows={1}
        aria-label="Your question"
        placeholder={placeholder}
        style={
          height === null ? undefined : { minHeight: height, maxHeight: `max(${height}px, 40vh)` }
        }
        className="field-sizing-content max-h-[40vh] min-h-[calc(var(--control)+12px)] flex-1 resize-none bg-transparent px-3 py-2.5 text-reading text-ink outline-none placeholder:text-muted"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            onSend();
          }
        }}
      />
      {/* Focus goes back to the box, so Enter sends what was said. */}
      <Dictate
        value={value}
        onChange={onChange}
        onToggle={() => box.current?.focus()}
        onStart={onDictate}
        onSend={talk ? onSend : undefined}
      />
      {busy ? (
        <IconButton
          icon={Square}
          label="Stop the answer"
          className="m-1.5"
          disabled={!canStop}
          onClick={onStop}
        />
      ) : (
        <IconButton
          icon={ArrowUp}
          type="submit"
          label="Ask"
          shortcut="Enter"
          disabled={!value.trim()}
          className="m-1.5 bg-accent! text-on-accent! hover:bg-accent-hover!"
        />
      )}
    </div>
  );
}

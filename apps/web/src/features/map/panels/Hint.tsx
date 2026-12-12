"use client";

import { X } from "lucide-react";
import { useEffect, useState } from "react";

const KEY = "paprish.hint.dismissed";

/** One line of how-to on the first visit, until dismissed. */
export function Hint() {
  const [show, setShow] = useState(false);
  useEffect(() => setShow(localStorage.getItem(KEY) !== "1"), []);
  if (!show) return null;
  return (
    <div
      className="pointer-events-auto flex items-center gap-3 border border-line bg-surface py-1.5 pr-1.5 pl-4 text-[13px] text-body"
      data-testid="hint"
    >
      <span>
        <b className="font-medium text-ink">Click a topic</b> to open it. Drag to move around,
        scroll to zoom, <kbd className="font-mono">Ctrl K</kbd> to search.
      </span>
      <button
        type="button"
        aria-label="Dismiss the tip"
        className="flex size-7 items-center justify-center text-icon hover:bg-hover hover:text-ink"
        onClick={() => {
          localStorage.setItem(KEY, "1");
          setShow(false);
        }}
      >
        <X className="size-4" />
      </button>
    </div>
  );
}

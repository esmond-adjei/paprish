"use client";

import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { OnTop } from "./OnTop";

export interface Point {
  x: number;
  y: number;
}

/** A card beside a point on screen, below it or else above, moved to stay inside the window. */
export function Floating({
  at,
  above,
  width,
  children,
  ...rest
}: {
  at: Point;
  /** Where the card's bottom edge goes when it opens upward; just above `at` by default. */
  above?: number;
  width: number;
  children: ReactNode;
} & React.HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: at.x, top: at.y + 10 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const win = el.ownerDocument.defaultView ?? window;
    const place = () => {
      const h = el.offsetHeight;
      const below = at.y + 10 + h < win.innerHeight - 8;
      setPos({
        left: Math.max(8, Math.min(at.x - width / 2, win.innerWidth - width - 8)),
        top: below ? at.y + 10 : Math.max(8, (above ?? at.y - 12) - h - 10),
      });
    };
    place();
    // Lists that fill in or filter as the reader types change the card's height after it opens.
    const watch = new ResizeObserver(place);
    watch.observe(el);
    win.addEventListener("resize", place);
    return () => {
      watch.disconnect();
      win.removeEventListener("resize", place);
    };
  }, [at.x, at.y, above, width]);
  return (
    <OnTop>
      <div
        ref={ref}
        className="fixed z-50 rounded-md border border-line-strong bg-surface shadow-overlay"
        style={{ ...pos, width }}
        {...rest}
      >
        {children}
      </div>
    </OnTop>
  );
}

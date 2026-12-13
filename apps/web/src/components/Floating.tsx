"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { OnTop } from "./OnTop";

export interface Point {
  x: number;
  y: number;
}

/** A card beside a point on screen, moved to stay inside the window. */
export function Floating({
  at,
  width,
  children,
  ...rest
}: {
  at: Point;
  width: number;
  children: ReactNode;
} & React.HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: at.x, top: at.y + 10 });
  useEffect(() => {
    const h = ref.current?.offsetHeight ?? 0;
    const below = at.y + 10 + h < window.innerHeight - 8;
    setPos({
      left: Math.max(8, Math.min(at.x - width / 2, window.innerWidth - width - 8)),
      top: below ? at.y + 10 : Math.max(8, at.y - h - 22),
    });
  }, [at.x, at.y, width]);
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

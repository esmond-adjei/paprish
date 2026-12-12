"use client";

import { type ReactNode, useEffect, useState } from "react";

const EXIT_MS = 200;

/** Keeps a closing element mounted long enough for its exit transition. */
export function usePresence(show: boolean, ms = EXIT_MS) {
  const [mounted, setMounted] = useState(show);
  useEffect(() => {
    if (show) {
      setMounted(true);
      return;
    }
    const t = window.setTimeout(() => setMounted(false), ms);
    return () => window.clearTimeout(t);
  }, [show, ms]);
  return { mounted: show || mounted, state: show ? "open" : "closed" } as const;
}

/** Fades its children in on mount and out before unmount. */
export function Presence({
  show,
  className = "",
  children,
}: {
  show: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { mounted, state } = usePresence(show);
  if (!mounted) return null;
  return (
    <div data-presence={state} className={className}>
      {children}
    </div>
  );
}

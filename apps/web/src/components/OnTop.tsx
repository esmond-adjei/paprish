"use client";

import { createContext, type ReactNode, use, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

const subscribe = () => () => {};

/** The document popups are drawn in: a panel popped out to its own window sets it; otherwise the page itself. */
export const PopupDocument = createContext<Document | null>(null);

/** Draws fixed-position popups on the page itself; dock panels clip and offset anything fixed inside them. */
export function OnTop({ children }: { children: ReactNode }) {
  const home = use(PopupDocument);
  const client = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  return client ? createPortal(children, (home ?? document).body) : null;
}

"use client";

import { type ReactNode, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

const subscribe = () => () => {};

/** Draws fixed-position popups on the page itself; dock panels clip and offset anything fixed inside them. */
export function OnTop({ children }: { children: ReactNode }) {
  const client = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  return client ? createPortal(children, document.body) : null;
}

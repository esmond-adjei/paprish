"use client";

import { createContext, type ReactNode, use } from "react";
import { createPortal } from "react-dom";

export const TabActionsSlot = createContext<HTMLElement | null>(null);

/** Puts a page's own actions in the tab bar, beside the tabs. */
export function TabActions({ children }: { children: ReactNode }) {
  const slot = use(TabActionsSlot);
  return slot ? createPortal(children, slot) : null;
}

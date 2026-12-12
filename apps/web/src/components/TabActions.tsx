"use client";

import { createContext, type ReactNode, use } from "react";
import { createPortal } from "react-dom";

export const TabActionsSlot = createContext<HTMLElement | null>(null);

/** False for a page kept open behind another tab. */
export const TabActive = createContext(true);

export const useTabActive = () => use(TabActive);

/** Puts a page's own actions in the tab bar, beside the tabs, while its tab is the one shown. */
export function TabActions({ children }: { children: ReactNode }) {
  const slot = use(TabActionsSlot);
  const active = use(TabActive);
  return slot && active ? createPortal(children, slot) : null;
}

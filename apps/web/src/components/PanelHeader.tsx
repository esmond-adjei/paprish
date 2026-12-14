"use client";

import { type ComponentProps, createContext, use, useCallback } from "react";
import { createPortal } from "react-dom";
import { create, type StoreApi, type UseBoundStore } from "zustand";

type Slots = UseBoundStore<StoreApi<Record<string, HTMLElement | null>>>;

/** One per dock, so two open papers never share a title row. */
export const createSlots = (): Slots => create<Record<string, HTMLElement | null>>(() => ({}));

export const SlotsContext = createContext<Slots | null>(null);

const none = createSlots();

/** Gives a dock window's title row to the panel showing in it. */
export function useSetHeaderSlot() {
  const slots = use(SlotsContext) ?? none;
  return useCallback(
    (panel: string, el: HTMLElement | null) => slots.setState({ [panel]: el }),
    [slots],
  );
}

export function useHeaderSlot(panel: string) {
  const slots = use(SlotsContext) ?? none;
  return slots((s) => s[panel] ?? null);
}

/** The title row a panel's header goes into: undefined outside the dock, null while it is not showing. */
export const HeaderSlot = createContext<HTMLElement | null | undefined>(undefined);

/** A panel's header row, drawn in its dock window's title row, or in place outside the dock. */
export function PanelHeader({ className = "", ...rest }: ComponentProps<"div">) {
  const slot = use(HeaderSlot);
  if (slot === undefined)
    return (
      <div
        {...rest}
        className={`flex h-control-lg shrink-0 items-center border-b border-line ${className}`}
      />
    );
  if (!slot) return null;
  // A squeezed title row scrolls sideways, by swipe or wheel, with its hidden ends faded.
  return createPortal(
    <div
      onWheel={(e) => {
        if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY;
      }}
      {...rest}
      className={`no-scrollbar fade-edges-x flex h-full min-w-0 flex-1 items-center overflow-x-auto overscroll-x-contain ${className}`}
    />,
    slot,
  );
}

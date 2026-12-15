import { create } from "zustand";

/** Bumped when papers are refiled from outside the library page, so it fetches them again. */
export const useFiling = create<{ tick: number; changed: () => void }>((set) => ({
  tick: 0,
  changed: () => set((s) => ({ tick: s.tick + 1 })),
}));

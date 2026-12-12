import { create } from "zustand";
import type { BBox } from "@/types/library";

interface JumpState {
  /** A sentence to show in a paper's PDF once its page is on screen. */
  to: { paperId: string; boxes: BBox[]; tick: number } | null;
  go: (paperId: string, boxes: BBox[]) => void;
  take: (paperId: string) => BBox[] | null;
}

export const useJump = create<JumpState>((set, get) => ({
  to: null,
  go: (paperId, boxes) => set({ to: { paperId, boxes, tick: (get().to?.tick ?? 0) + 1 } }),
  take: (paperId) => {
    const to = get().to;
    if (to?.paperId !== paperId) return null;
    set({ to: null });
    return to.boxes;
  },
}));

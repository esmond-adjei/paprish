import { create } from "zustand";
import type { Annotation } from "@/types/library";

export interface ChatContext {
  kind: "selection" | "topic" | "picture";
  text: string;
  /** What the reader sees on the attached chip. */
  label: string;
  /** A part of a page as a data URL, for a model that can see. */
  image?: string;
}

interface AskState {
  /** Set by "Explain" and "Ask about this topic"; the chat panel takes it once it is open. */
  pending: { context: ChatContext; ask?: string; tick: number } | null;
  /** Notes and highlights the chat made, for the PDF to show without reloading its notes. */
  kept: Annotation[];
  request: (context: ChatContext, ask?: string) => void;
  take: () => AskState["pending"];
  keep: (notes: Annotation[]) => void;
}

export const useAsk = create<AskState>((set, get) => ({
  pending: null,
  kept: [],
  request: (context, ask) =>
    set({ pending: { context, ask, tick: (get().pending?.tick ?? 0) + 1 } }),
  take: () => {
    const p = get().pending;
    if (p) set({ pending: null });
    return p;
  },
  keep: (notes) => set({ kept: notes }),
}));

import { create } from "zustand";
import type { Annotation } from "@/types/library";

export interface ChatContext {
  kind: "selection" | "topic";
  text: string;
  /** What the reader sees on the attached chip. */
  label: string;
}

interface ChatState {
  /** Set by "Explain" and "Ask about this topic"; the chat panel takes it once it is open. */
  pending: { context: ChatContext; ask?: string; tick: number } | null;
  /** A note the chat made, for the PDF to show without reloading its notes. */
  kept: Annotation | null;
  request: (context: ChatContext, ask?: string) => void;
  take: () => ChatState["pending"];
  keep: (note: Annotation) => void;
}

export const useChat = create<ChatState>((set, get) => ({
  pending: null,
  kept: null,
  request: (context, ask) =>
    set({ pending: { context, ask, tick: (get().pending?.tick ?? 0) + 1 } }),
  take: () => {
    const p = get().pending;
    if (p) set({ pending: null });
    return p;
  },
  keep: (note) => set({ kept: note }),
}));

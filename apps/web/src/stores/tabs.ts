import { create } from "zustand";
import type { PaperRecord } from "@/types/library";

export interface PaperTab {
  id: string;
  title: string;
  kind?: PaperRecord["kind"];
}

const KEY = "paprish.tabs";

interface TabsState {
  papers: PaperTab[];
  loaded: boolean;
  /** How often each paper's window was started afresh. */
  rounds: Record<string, number>;
  /** Adds the paper's tab, or renames it if it is already open. */
  open: (tab: PaperTab) => void;
  close: (id: string) => void;
  /** Moves the paper's tab to `to` among the paper tabs. */
  move: (id: string, to: number) => void;
  /** Starts the paper's window afresh, after its notes or highlights changed elsewhere. */
  reload: (id: string) => void;
  load: () => void;
}

const save = (papers: PaperTab[]) => localStorage.setItem(KEY, JSON.stringify(papers));

/** Papers open as tabs beside the library, kept across reloads like Zotero's. */
export const useTabs = create<TabsState>()((set, get) => ({
  papers: [],
  loaded: false,
  rounds: {},
  open: (tab) => {
    get().load();
    const papers = get().papers.some((p) => p.id === tab.id)
      ? get().papers.map((p) => (p.id === tab.id ? tab : p))
      : [...get().papers, tab];
    set({ papers });
    save(papers);
  },
  close: (id) => {
    get().load();
    const papers = get().papers.filter((p) => p.id !== id);
    set({ papers });
    save(papers);
  },
  move: (id, to) => {
    get().load();
    const tab = get().papers.find((p) => p.id === id);
    if (!tab) return;
    const papers = get().papers.filter((p) => p.id !== id);
    papers.splice(Math.max(0, Math.min(to, papers.length)), 0, tab);
    set({ papers });
    save(papers);
  },
  reload: (id) => set((s) => ({ rounds: { ...s.rounds, [id]: (s.rounds[id] ?? 0) + 1 } })),
  // Lazy, because a page's effects run before the frame's and may open a tab first.
  load: () => {
    if (get().loaded) return;
    set({ loaded: true });
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "[]");
      if (Array.isArray(saved)) set({ papers: saved.filter((t) => t?.id && t?.title) });
    } catch {}
  },
}));

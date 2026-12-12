import { create } from "zustand";

export interface Notice {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
  /** How long it stays, unless the pointer or focus is on it. */
  ms: number;
  /** Runs when it goes away without its action being taken. */
  onClose?: () => void;
}

interface Notices {
  notices: Notice[];
  notify: (n: Omit<Notice, "id" | "ms"> & { ms?: number }) => number;
  dismiss: (id: number, acted?: boolean) => void;
}

let next = 1;

export const useNotices = create<Notices>((set, get) => ({
  notices: [],
  notify: (n) => {
    const id = next++;
    const pushed = get().notices.slice(0, -2);
    set((s) => ({ notices: [...s.notices.slice(-2), { ms: 6000, ...n, id }] }));
    for (const old of pushed) old.onClose?.();
    return id;
  },
  dismiss: (id, acted = false) => {
    const gone = get().notices.find((n) => n.id === id);
    set((s) => ({ notices: s.notices.filter((n) => n.id !== id) }));
    if (gone && !acted) gone.onClose?.();
  },
}));

export const notify = (n: Parameters<Notices["notify"]>[0]) => useNotices.getState().notify(n);

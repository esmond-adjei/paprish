import { create } from "zustand";

export interface Notice {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
  /** How long it stays, unless the pointer or focus is on it. */
  ms: number;
  /** May wait for the end of a focus session. */
  later?: boolean;
  /** Runs when it goes away without its action being taken. */
  onClose?: () => void;
}

interface Notices {
  notices: Notice[];
  held: Parameters<Notices["notify"]>[0][] | null;
  /** Keeps notices that can wait until let go. */
  hold: (on: boolean) => void;
  notify: (n: Omit<Notice, "id" | "ms"> & { ms?: number }) => number;
  dismiss: (id: number, acted?: boolean) => void;
}

let next = 1;

export const useNotices = create<Notices>((set, get) => ({
  notices: [],
  held: null,
  hold: (on) => {
    const { held } = get();
    if (on === (held !== null)) return;
    set({ held: on ? [] : null });
    for (const n of held ?? []) get().notify(n);
  },
  notify: (n) => {
    const id = next++;
    const { held } = get();
    if (n.later && held) {
      set({ held: [...held, n] });
      return id;
    }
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

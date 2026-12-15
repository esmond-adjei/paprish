import { create } from "zustand";
import { readStored } from "@/hooks/useStored";
import { api } from "@/lib/api";
import type { GraphIndex } from "@/lib/graph";
import { localDay, type Pages } from "@/lib/reading";
import { useFocus } from "@/stores/focus";
import type { DocModel } from "@/types/docmodel";

interface Reading {
  day: string;
  today: number;
  pages: Pages;
}

interface ReadingState {
  /** Off stops counting and takes the reading tools out of the status bar. */
  on: boolean;
  /** The paper whose time is running this moment. */
  counting: string | null;
  restore: () => void;
  setOn: (on: boolean) => void;
  byPaper: Record<string, Reading>;
  /** The page each open PDF is at. */
  place: Record<string, { page: number; of: number }>;
  /** What an open paper page knows, for the status bar to use. */
  about: Record<string, { doc: DocModel | null; index: GraphIndex | null }>;
  /** A page asked for from outside the reader. */
  to: { paperId: string; page: number } | null;
  load: (paperId: string) => Promise<void>;
  tick: (paperId: string, page: number, seconds: number) => void;
  flush: () => Promise<void>;
  take: (paperId: string) => number | null;
}

const KEY = "paprish.reading";
const EMPTY: Omit<Reading, "day"> = { today: 0, pages: {} };
// Seconds not yet on the server, by paper, then day, then page.
let unsent: Record<string, Record<string, Pages>> = {};

const add = (pages: Pages, page: number, seconds: number): Pages => ({
  ...pages,
  [page]: (pages[page] ?? 0) + seconds,
});

const keep = (paperId: string, day: string, pages: Pages) => {
  unsent[paperId] ??= {};
  const days = unsent[paperId];
  for (const [page, s] of Object.entries(pages)) days[day] = add(days[day] ?? {}, Number(page), s);
};

/** Time spent reading each paper: counted by the PDF reader, kept by the server, shown in the status bar. */
export const useReading = create<ReadingState>()((set, get) => ({
  on: true,
  counting: null,
  restore: () => set({ on: readStored(KEY) !== "off" }),
  setOn: (on) => {
    localStorage.setItem(KEY, on ? "on" : "off");
    set({ on });
  },
  byPaper: {},
  place: {},
  about: {},
  to: null,
  load: async (paperId) => {
    if (get().byPaper[paperId]) return;
    const day = localDay();
    const known = await api.reading(paperId, day).catch(() => EMPTY);
    set((s) => ({ byPaper: { ...s.byPaper, [paperId]: { day, ...known } } }));
  },
  tick: (paperId, page, seconds) => {
    const day = localDay();
    keep(paperId, day, { [page]: seconds });
    const was = get().byPaper[paperId] ?? { day, ...EMPTY };
    const now = {
      day,
      today: (was.day === day ? was.today : 0) + seconds,
      pages: add(was.pages, page, seconds),
    };
    set((s) => ({ byPaper: { ...s.byPaper, [paperId]: now } }));
    useFocus.getState().read(paperId, page, seconds);
  },
  flush: async () => {
    const sending = unsent;
    unsent = {};
    await Promise.all(
      Object.entries(sending).flatMap(([paperId, days]) =>
        Object.entries(days).map(async ([day, held]) => {
          const whole: Pages = {};
          for (const [page, s] of Object.entries(held)) {
            const sent = Math.floor(s);
            if (sent) whole[Number(page)] = sent;
            if (s > sent) keep(paperId, day, { [page]: s - sent });
          }
          if (!Object.keys(whole).length) return;
          await api.addReading(paperId, { day, pages: whole }).catch((e) => {
            // Anything but an unreachable server would be refused again.
            if (e?.status === 0 || e?.status >= 500) keep(paperId, day, whole);
          });
        }),
      ),
    );
  },
  take: (paperId) => {
    const { to } = get();
    if (to?.paperId !== paperId) return null;
    set({ to: null });
    return to.page;
  },
}));

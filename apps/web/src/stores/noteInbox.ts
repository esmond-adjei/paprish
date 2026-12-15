import { create } from "zustand";
import type { Annotation, BBox } from "@/types/library";

export type QuoteColour = NonNullable<Annotation["color"]>;

export interface QuoteAttrs {
  /** The highlight it came from; the quote outlives it. */
  annotationId: string | null;
  quote: string;
  page: number;
  color: QuoteColour;
  boxes: BBox[];
}

/** Drag data for a highlight dropped into a notebook. */
export const QUOTE_MIME = "application/x-paprish-quote";

export const quoteOf = (a: Annotation): QuoteAttrs => ({
  annotationId: a.id,
  quote: a.quote ?? "",
  page: a.page,
  color: a.color ?? "yellow",
  boxes: a.bboxes ?? [],
});

/** Quotes sent to a paper's notebook, and a block to show in it, held until its panel is open to take them. */
export const useNoteInbox = create<{
  waiting: { paperId: string; quote: QuoteAttrs }[];
  block: { paperId: string; index: number } | null;
  tick: number;
  send: (paperId: string, quote: QuoteAttrs) => void;
  take: (paperId: string) => QuoteAttrs[];
  show: (paperId: string, index: number) => void;
  takeBlock: (paperId: string) => number | null;
}>((set, get) => ({
  waiting: [],
  block: null,
  tick: 0,
  send: (paperId, quote) =>
    set((s) => ({ waiting: [...s.waiting, { paperId, quote }], tick: s.tick + 1 })),
  show: (paperId, index) => set((s) => ({ block: { paperId, index }, tick: s.tick + 1 })),
  takeBlock: (paperId) => {
    const b = get().block;
    if (b?.paperId !== paperId) return null;
    set({ block: null });
    return b.index;
  },
  take: (paperId) => {
    const mine = get().waiting.filter((w) => w.paperId === paperId);
    if (mine.length) set((s) => ({ waiting: s.waiting.filter((w) => w.paperId !== paperId) }));
    return mine.map((w) => w.quote);
  },
}));

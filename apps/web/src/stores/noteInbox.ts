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

/** Quotes sent to a paper's notebook, held until its panel is open to take them. */
export const useNoteInbox = create<{
  waiting: { paperId: string; quote: QuoteAttrs }[];
  tick: number;
  send: (paperId: string, quote: QuoteAttrs) => void;
  take: (paperId: string) => QuoteAttrs[];
}>((set, get) => ({
  waiting: [],
  tick: 0,
  send: (paperId, quote) =>
    set((s) => ({ waiting: [...s.waiting, { paperId, quote }], tick: s.tick + 1 })),
  take: (paperId) => {
    const mine = get().waiting.filter((w) => w.paperId === paperId);
    if (mine.length) set((s) => ({ waiting: s.waiting.filter((w) => w.paperId !== paperId) }));
    return mine.map((w) => w.quote);
  },
}));

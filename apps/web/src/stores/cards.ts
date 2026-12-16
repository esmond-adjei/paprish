import { create } from "zustand";
import type { Point } from "@/components/Floating";
import { api, explain } from "@/lib/api";
import { placed } from "@/lib/cards";
import { localDay } from "@/lib/reading";
import { useFocus } from "@/stores/focus";
import { notify } from "@/stores/notices";
import type { Card, CardEdit, Deck, SourceSpan, Sureness } from "@/types/library";

/** A card the reader is making, from something they picked out. */
export interface Draft {
  paperId: string;
  at: Point;
  prompt?: string;
  answer?: string;
  spans?: SourceSpan[];
  /** A picture cut from a page, as a data URL. */
  image?: string;
}

interface CardsState {
  decks: Record<string, Deck>;
  writing: Record<string, boolean>;
  /** How far the round in each open Cards window is. */
  rounds: Record<string, { done: number; of: number } | null>;
  setRound: (paperId: string, round: { done: number; of: number } | null) => void;
  draft: Draft | null;
  /** Cards to ask in a popover, from the map or the margin. */
  asking: { paperId: string; ids: string[]; at: Point } | null;
  load: (paperId: string) => Promise<void>;
  /** Has the model write more questions, which takes a minute or so. */
  write: (paperId: string) => Promise<void>;
  answer: (card: Card, sure: Sureness, correct: boolean, daily?: boolean) => Promise<Card | null>;
  remove: (card: Card) => Promise<void>;
  archive: (card: Card, archived: boolean) => Promise<void>;
  edit: (card: Card, edit: CardEdit) => Promise<void>;
  add: (paperId: string, prompt: string, answer: string) => Promise<void>;
  make: (draft: Draft, prompt: string, answer: string) => Promise<void>;
  start: (draft: Draft) => void;
  ask: (paperId: string, ids: string[], at: Point) => void;
  close: () => void;
}

export const useCards = create<CardsState>()((set, get) => {
  const change = (paperId: string, to: (cards: Card[]) => Card[]) =>
    set((s) => {
      const deck = s.decks[paperId];
      return deck ? { decks: { ...s.decks, [paperId]: { ...deck, cards: to(deck.cards) } } } : s;
    });
  const put = (card: Card) =>
    set((s) => {
      const deck = s.decks[card.paper.id];
      return deck ? { decks: { ...s.decks, [card.paper.id]: placed(deck, card) } } : s;
    });
  const attempt = async (what: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (e) {
      notify({ text: `Couldn't ${what} the question: ${explain(e)}` });
    }
  };
  return {
    decks: {},
    writing: {},
    rounds: {},
    setRound: (paperId, round) => set((s) => ({ rounds: { ...s.rounds, [paperId]: round } })),
    draft: null,
    asking: null,
    load: async (paperId) => {
      const deck = await api.cards(paperId, localDay());
      set((s) => ({ decks: { ...s.decks, [paperId]: deck } }));
    },
    write: async (paperId) => {
      if (get().writing[paperId]) return;
      set((s) => ({ writing: { ...s.writing, [paperId]: true } }));
      try {
        const deck = await api.writeCards(paperId, localDay());
        set((s) => ({ decks: { ...s.decks, [paperId]: deck } }));
      } catch (e) {
        notify({ text: explain(e) });
      }
      set((s) => ({ writing: { ...s.writing, [paperId]: false } }));
    },
    answer: async (card, sure, correct, daily = false) => {
      useFocus.getState().answered(card.paper.id);
      try {
        const now = await api.answerCard(card.id, { day: localDay(), sure, correct, daily });
        change(card.paper.id, (cards) =>
          cards.map((c) => (c.id === now.id ? { ...c, memory: now.memory } : c)),
        );
        return now;
      } catch (e) {
        notify({ text: `Your answer wasn't saved. ${explain(e)}` });
        return null;
      }
    },
    remove: (card) =>
      attempt("delete", async () => {
        await api.removeCard(card.id);
        const without = (cards: Card[] = []) => cards.filter((c) => c.id !== card.id);
        set((s) => {
          const deck = s.decks[card.paper.id];
          if (!deck) return s;
          const left = {
            ...deck,
            cards: without(deck.cards),
            daily: without(deck.daily),
            archived: without(deck.archived),
          };
          return { decks: { ...s.decks, [card.paper.id]: left } };
        });
        notify({
          text: "Question deleted.",
          action: {
            label: "Undo",
            run: () => void attempt("restore", async () => put(await api.restoreCard(card.id))),
          },
        });
      }),
    archive: (card, archived) =>
      attempt(archived ? "archive" : "restore", async () => {
        put(await api.editCard(card.id, { archived }));
        if (archived)
          notify({
            text: "Question archived.",
            action: { label: "Undo", run: () => void get().archive(card, false) },
          });
      }),
    edit: async (card, edit) => put(await api.editCard(card.id, edit)),
    add: async (paperId, prompt, answer) => {
      const card = await api.addCard(paperId, { prompt, answer, spans: [], picture: null });
      change(paperId, (cards) => [card, ...cards]);
    },
    make: async (draft, prompt, answer) => {
      const picture = draft.image
        ? (await api.addNotePicture(draft.paperId, await (await fetch(draft.image)).blob())).src
        : null;
      const card = await api.addCard(draft.paperId, {
        prompt,
        answer,
        spans: draft.spans ?? [],
        picture,
      });
      change(draft.paperId, (cards) => [card, ...cards]);
      set({ draft: null });
      notify({ text: "Card made. It is in the Cards window." });
    },
    start: (draft) => set({ draft, asking: null }),
    ask: (paperId, ids, at) => set({ asking: { paperId, ids, at }, draft: null }),
    close: () => set({ draft: null, asking: null }),
  };
});

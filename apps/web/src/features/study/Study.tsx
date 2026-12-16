"use client";

import { PenLine, Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { PanelEmpty } from "@/components/PanelEmpty";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { explain } from "@/lib/api";
import { askable, nextDue } from "@/lib/cards";
import { localDay } from "@/lib/reading";
import { useCards } from "@/stores/cards";
import type { Card, SourceSpan } from "@/types/library";
import { Calibration } from "./Calibration";
import { Question } from "./Question";

const later = (days: number | null) =>
  days === null
    ? ""
    : days === 1
      ? "The next cards come back tomorrow."
      : `The next cards come back in ${days} days.`;

/** A round of cards: the ones to ask, in order, with a missed card asked once more at the end. */
interface Round {
  queue: string[];
  done: number;
  again: ReadonlySet<string>;
  skipped: ReadonlySet<string>;
}

const roundOf = (cards: Card[]): Round => ({
  queue: cards.map((c) => c.id),
  done: 0,
  again: new Set(),
  skipped: new Set(),
});

/** Test yourself on one paper, with cards brought back on a widening schedule. */
export function Study({
  paperId,
  readable,
  revision,
  onOpenSource,
}: {
  paperId: string;
  /** The paper's text is read, so questions can be written from it. */
  readable: boolean;
  /** Changes with the map, whose links the cards are made from. */
  revision: string | null;
  onOpenSource?: (spans: SourceSpan[]) => void;
}) {
  const deck = useCards((s) => s.decks[paperId]);
  const writing = useCards((s) => s.writing[paperId] ?? false);
  const [problem, setProblem] = useState<string | null>(null);
  const [round, setRound] = useState<Round | null>(null);
  const day = localDay();

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new map is a reason to ask again
  useEffect(() => {
    useCards
      .getState()
      .load(paperId)
      .then(
        () => setProblem(null),
        (e) => setProblem(explain(e)),
      );
  }, [paperId, revision]);

  const byId = useMemo(() => new Map(deck?.cards.map((c) => [c.id, c])), [deck]);
  // A round starts once; cards written or made meanwhile join its end.
  useEffect(() => {
    if (!deck) return;
    const ready = deck.cards.filter((c) => askable(c, day));
    setRound((was) => {
      if (!was) return roundOf(ready);
      const known = new Set([...was.queue, ...was.skipped]);
      const fresh = ready.filter((c) => !known.has(c.id) && !c.memory).map((c) => c.id);
      const queue = [...was.queue.filter((id) => byId.has(id)), ...fresh];
      return queue.join() === was.queue.join() ? was : { ...was, queue };
    });
  }, [deck, byId, day]);

  const done = round?.done ?? 0;
  const left = round?.queue.length ?? 0;
  // The status bar shows how far the round is, while this window is open.
  useEffect(() => {
    useCards.getState().setRound(paperId, left ? { done, of: done + left } : null);
  }, [paperId, done, left]);
  useEffect(() => () => useCards.getState().setRound(paperId, null), [paperId]);

  const write = () => void useCards.getState().write(paperId);
  const writer = readable && (
    <Button icon={PenLine} loading={writing} onClick={write}>
      {writing ? "Writing questions" : deck?.written ? "Write more questions" : "Write questions"}
    </Button>
  );

  if (problem && !deck) return <PanelEmpty>{problem}</PanelEmpty>;
  if (!deck || !round) return <PanelEmpty>Gathering the cards.</PanelEmpty>;
  if (!deck.cards.length)
    return (
      <Centre>
        <p className="max-w-xs text-ui text-muted">
          {readable
            ? "Have questions written from this paper, or make your own from a highlight, a figure or an answer in the chat."
            : "Questions can be written once the paper has been read."}
        </p>
        {writer}
      </Centre>
    );

  const id = round.queue[0];
  const card = id ? byId.get(id) : undefined;
  const passed = deck.cards.filter((c) => round.skipped.has(c.id) && askable(c, day));
  if (!card && passed.length)
    return (
      <Centre>
        <p className="text-reading text-ink">Round done.</p>
        <p className="text-ui text-muted">
          You skipped {passed.length} {passed.length === 1 ? "question" : "questions"}.
        </p>
        <Button variant="primary" onClick={() => setRound(roundOf(passed))}>
          {passed.length === 1 ? "Ask it now" : "Ask them now"}
        </Button>
        <Calibration />
      </Centre>
    );
  if (!card)
    return (
      <Centre>
        <p className="text-reading text-ink">All caught up.</p>
        <p className="text-ui text-muted">{later(nextDue(deck.cards, day))}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button onClick={() => setRound(roundOf(deck.cards))}>
            Go through all {deck.cards.length} again
          </Button>
          {writer}
        </div>
        <Calibration />
      </Centre>
    );

  const next = () =>
    setRound((r) => {
      if (!r) return r;
      const missed = byId.get(card.id)?.memory?.correct === false && !r.again.has(card.id);
      const rest = r.queue.slice(1);
      return missed
        ? { ...r, queue: [...rest, card.id], again: new Set([...r.again, card.id]) }
        : { ...r, queue: rest, done: r.done + 1 };
    });
  // Skipped once, it waits at the end of the round; skipped again, it leaves it.
  const skip = () =>
    setRound((r) => {
      if (!r) return r;
      const rest = r.queue.slice(1);
      const gone = r.skipped.has(card.id) || !rest.length;
      const skipped = new Set([...r.skipped, card.id]);
      return { ...r, queue: gone ? rest : [...rest, card.id], skipped };
    });
  return (
    <section
      aria-label="Cards"
      className="flex size-full flex-col gap-5 overflow-auto bg-page px-[max(1rem,calc(50%-23rem))] py-4"
    >
      <div className="rounded-md border border-line bg-surface p-5">
        <Question
          key={`${card.id}:${round.again.has(card.id)}`}
          card={card}
          onAnswer={(sure, correct) => useCards.getState().answer(card, sure, correct)}
          onNext={next}
          onSkip={skip}
          onOpenSource={onOpenSource}
          action={
            <IconButton
              icon={Trash2}
              size="sm"
              danger
              label="Remove this question"
              onClick={() =>
                void useCards
                  .getState()
                  .remove(card)
                  .catch(() => {})
              }
            />
          }
        />
      </div>
    </section>
  );
}

const Centre = ({ children }: { children: ReactNode }) => (
  <section
    aria-label="Cards"
    className="grid size-full place-items-center overflow-auto bg-page px-8 py-6 text-center"
  >
    <div className="grid w-full max-w-md justify-items-center gap-4">{children}</div>
  </section>
);

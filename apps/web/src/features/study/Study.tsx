"use client";

import { useEffect, useMemo, useState } from "react";
import { MathText } from "@/components/MathText";
import { PanelEmpty } from "@/components/PanelEmpty";
import { Button } from "@/components/ui/Button";
import { api } from "@/lib/api";
import type { GraphIndex } from "@/lib/graph";
import { useFocus } from "@/stores/focus";
import type { Term } from "@/types/library";
import type { SourceSpan } from "@/types/papergraph";
import {
  answer,
  type Card,
  deckOf,
  dueCards,
  loadProgress,
  nextDue,
  saveProgress,
  today,
} from "./deck";

const KIND: Record<string, string> = {
  term: "Term",
  method: "Method",
  result: "Result",
  claim: "Claim",
  limitation: "Limitation",
};

const later = (days: number | null) =>
  days === null
    ? ""
    : days === 1
      ? "The next cards come back tomorrow."
      : `The next cards come back in ${days} days.`;

/** Test-yourself cards from the paper's terms and map, brought back on a widening schedule. */
export function Study({
  paperId,
  index,
  onOpenSource,
}: {
  paperId: string;
  index: GraphIndex | null;
  onOpenSource?: (spans: SourceSpan[]) => void;
}) {
  const [terms, setTerms] = useState<Term[] | null>(null);
  const [progress, setProgress] = useState(() => loadProgress(paperId));
  const [round, setRound] = useState<{ queue: Card[]; of: number } | null>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    let live = true;
    api.terms(paperId).then(
      (g) => live && setTerms(g?.terms ?? []),
      () => live && setTerms([]),
    );
    return () => {
      live = false;
    };
  }, [paperId]);

  const deck = useMemo(() => (terms ? deckOf(terms, index) : []), [terms, index]);
  const start = (cards: Card[]) => {
    setRound({ queue: cards, of: cards.length });
    setShown(false);
  };
  const queue = round?.queue ?? (terms ? dueCards(deck, progress, today()) : []);
  const of = round?.of ?? queue.length;
  const card = queue[0];

  const mark = (knew: boolean) => {
    if (!card) return;
    // The break's cards in the status bar keep the same record, so start from what is saved.
    const next = answer(loadProgress(paperId), card.id, knew, today());
    saveProgress(paperId, next);
    useFocus.getState().answered(paperId);
    setProgress(next);
    const rest = queue.slice(1);
    setRound({ queue: knew ? rest : [...rest, card], of });
    setShown(false);
  };

  if (!terms) return <PanelEmpty>Gathering the cards.</PanelEmpty>;
  if (!deck.length)
    return (
      <PanelEmpty>
        Cards come from the paper's key terms and its map. Find the terms from the PDF's Terms list,
        or build the map.
      </PanelEmpty>
    );
  if (!card)
    return (
      <div className="grid size-full place-items-center bg-page px-8 text-center">
        <div className="grid justify-items-center gap-3">
          <p className="text-reading text-ink">All caught up.</p>
          <p className="text-ui text-muted">{later(nextDue(deck, progress, today()))}</p>
          <Button onClick={() => start(deck)}>Go through all {deck.length} again</Button>
        </div>
      </div>
    );

  const done = of - queue.length;
  return (
    <section
      aria-label="Cards"
      className="flex size-full flex-col gap-4 overflow-auto bg-page px-[max(1rem,calc(50%-23rem))] py-4"
    >
      <div className="flex items-center gap-3 text-caption text-muted">
        <span
          role="progressbar"
          aria-label="Cards done"
          aria-valuemin={0}
          aria-valuemax={of}
          aria-valuenow={done}
          className="block h-1 flex-1 overflow-hidden rounded-full bg-line"
        >
          <span
            className="block h-full rounded-full bg-accent"
            style={{ width: `${(done / of) * 100}%` }}
          />
        </span>
        <span className="tabular-nums">
          {done} of {of}
        </span>
      </div>
      <article className="grid gap-3 rounded-md border border-line bg-surface p-5">
        <p className="text-caption font-medium text-accent">{KIND[card.kind] ?? "Topic"}</p>
        <h3 className="text-title text-ink">
          <MathText text={card.front} />
        </h3>
        <p className="text-ui text-muted">{card.ask}</p>
        {shown && (
          <div className="grid gap-2 border-t border-line pt-3">
            <p className="text-reading text-body">
              <MathText text={card.back} />
            </p>
            {card.spans?.length && onOpenSource ? (
              <button
                type="button"
                className="justify-self-start text-caption text-accent underline-offset-2 hover:underline"
                onClick={() => card.spans && onOpenSource(card.spans)}
              >
                Show where the paper says this
              </button>
            ) : null}
          </div>
        )}
      </article>
      <div className="flex gap-2">
        {shown ? (
          <>
            <Button className="flex-1" onClick={() => mark(false)}>
              Again
            </Button>
            <Button className="flex-1" variant="primary" onClick={() => mark(true)}>
              Got it
            </Button>
          </>
        ) : (
          <Button className="flex-1" variant="primary" onClick={() => setShown(true)}>
            Show the answer
          </Button>
        )}
      </div>
    </section>
  );
}

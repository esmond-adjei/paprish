"use client";

import { Coffee, Lightbulb } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { MathText } from "@/components/MathText";
import { Button } from "@/components/ui/Button";
import { CardsWindow } from "@/components/ui/WindowIcons";
import {
  answer,
  type Card,
  deckOf,
  dueCards,
  loadProgress,
  saveProgress,
  today,
} from "@/features/study/deck";
import { api } from "@/lib/api";
import { clock } from "@/lib/reading";
import { useFocus } from "@/stores/focus";
import { useReading } from "@/stores/reading";
import { BarButton, BarPopover, ICON, useNow } from "./parts";

const CARDS = 3;

export function BreakClock() {
  const ends = useFocus((s) => s.breakEnds);
  const now = useNow(true);
  return (
    <span className="flex shrink-0 items-center gap-1.5 px-1.5">
      <Coffee className={ICON} strokeWidth={1.75} aria-hidden />
      {ends > now ? (
        <>
          <span className="@max-[600px]:hidden">Break</span>
          <span className="text-ink tabular-nums">{clock(ends - now)}</span>
        </>
      ) : (
        <span className="text-ink">Break over</span>
      )}
    </span>
  );
}

/** One question to recall, then a few due cards, then nothing: a break should end up a rest. */
export function BreakPrompt({ paperId, onRecall }: { paperId: string; onRecall: () => void }) {
  const index = useReading((s) => s.about[paperId]?.index ?? null);
  const [cards, setCards] = useState<Card[] | null>(null);
  const [recalled, setRecalled] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  // Dealt once, so a card answered now is not dealt again.
  useEffect(() => {
    let alive = true;
    const deal = (terms: Parameters<typeof deckOf>[0]) => {
      if (!alive) return;
      setCards(
        (was) =>
          was ?? dueCards(deckOf(terms, index), loadProgress(paperId), today()).slice(0, CARDS),
      );
    };
    api.terms(paperId).then(
      (g) => deal(g?.terms ?? []),
      () => deal([]),
    );
    return () => {
      alive = false;
    };
  }, [paperId, index]);

  if (!recalled)
    return (
      <BarButton
        label="Write down the main idea"
        className="min-w-0 shrink! text-ink"
        onClick={() => {
          setRecalled(true);
          onRecall();
        }}
      >
        <Lightbulb className={ICON} strokeWidth={1.75} aria-hidden />
        <span className="min-w-0 fade-end">What was the main idea?</span>
      </BarButton>
    );

  const card = cards?.[0];
  if (!card) return <span className="fade-end">Rest your eyes for a while.</span>;
  const mark = (knew: boolean) => {
    saveProgress(paperId, answer(loadProgress(paperId), card.id, knew, today()));
    panel.current?.hidePopover();
    setCards((all) => all?.slice(1) ?? null);
  };
  return (
    <BarPopover
      label="Card"
      panel={panel}
      className="min-w-0 shrink! text-ink"
      button={
        <>
          <CardsWindow className={ICON} strokeWidth={1.75} aria-hidden />
          <span className="min-w-0 fade-end">
            <MathText text={card.front} />
          </span>
          <span className="shrink-0 text-muted @max-[860px]:hidden">{card.ask}</span>
        </>
      }
    >
      <p className="text-muted">{card.ask}</p>
      <p className="mt-1 max-h-60 overflow-y-auto text-ink">
        <MathText text={card.back} />
      </p>
      <div className="mt-3 flex gap-2">
        <Button className="flex-1" onClick={() => mark(false)}>
          Again
        </Button>
        <Button className="flex-1" variant="primary" onClick={() => mark(true)}>
          Got it
        </Button>
      </div>
    </BarPopover>
  );
}

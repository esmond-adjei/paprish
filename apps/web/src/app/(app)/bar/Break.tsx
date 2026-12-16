"use client";

import { Coffee, Lightbulb } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CardsWindow } from "@/components/ui/WindowIcons";
import { Question } from "@/features/study/Question";
import { askable, KIND } from "@/lib/cards";
import { clock, localDay } from "@/lib/reading";
import { useCards } from "@/stores/cards";
import { useFocus } from "@/stores/focus";
import type { Card } from "@/types/library";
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
  const [cards, setCards] = useState<Card[] | null>(null);
  const [recalled, setRecalled] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const finished = useRef(false);

  // Dealt once, so a card answered now is not dealt again.
  useEffect(() => {
    let alive = true;
    const { load } = useCards.getState();
    load(paperId).then(
      () => {
        const deck = useCards.getState().decks[paperId]?.cards ?? [];
        if (alive)
          setCards(
            (was) =>
              was ??
              // A defence takes thought and writing, which is no rest.
              deck.filter((c) => c.kind !== "defend" && askable(c, localDay())).slice(0, CARDS),
          );
      },
      () => alive && setCards([]),
    );
    return () => {
      alive = false;
    };
  }, [paperId]);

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
  return (
    <BarPopover
      label="Question"
      panel={panel}
      wide
      onClose={() => {
        if (!finished.current) return;
        finished.current = false;
        setCards((all) => all?.slice(1) ?? null);
      }}
      className="min-w-0 shrink! text-ink"
      button={
        <>
          <CardsWindow className={ICON} strokeWidth={1.75} aria-hidden />
          <span className="min-w-0 fade-end">{KIND[card.kind]}</span>
        </>
      }
    >
      <div className="max-h-[min(34rem,75vh)] overflow-y-auto p-1">
        <Question
          card={card}
          nextLabel="Done"
          onAnswer={(sure, correct) => {
            finished.current = true;
            return useCards.getState().answer(card, sure, correct);
          }}
          onNext={() => panel.current?.hidePopover()}
          onSkip={() => {
            finished.current = true;
            panel.current?.hidePopover();
          }}
        />
      </div>
    </BarPopover>
  );
}

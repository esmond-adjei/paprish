"use client";

import { CalendarCheck2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTabActive } from "@/components/TabActions";
import { EmptyState } from "@/components/ui/EmptyState";
import { api, explain } from "@/lib/api";
import { localDay } from "@/lib/reading";
import { useCards } from "@/stores/cards";
import type { DailyCards, SourceSpan } from "@/types/library";
import { Calibration } from "./Calibration";
import { Question } from "./Question";
import { useDay } from "./useDay";

/** Five questions a day, mixed from the papers the reader has spent time in. */
export function Daily({ onOpen }: { onOpen: (paperId: string, spans: SourceSpan[]) => void }) {
  const active = useTabActive();
  const [dealt, setDealt] = useState<DailyCards | null>(null);
  const [at, setAt] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const today = useDay();
  const day = useRef("");
  const open = useRef(false);

  const deal = useCallback(async () => {
    const today = localDay();
    // Coming back keeps the question on screen, unless the day has turned.
    if (open.current && day.current === today) return;
    try {
      const got = await api.dailyCards(today);
      day.current = today;
      open.current = got.cards.length > 0;
      setDealt(got);
      setAt(0);
      setProblem(null);
    } catch (e) {
      setProblem(explain(e));
    }
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new day deals again
  useEffect(() => {
    if (active) void deal();
  }, [active, deal, today]);

  const card = dealt?.cards[at];
  const done = (dealt?.done ?? 0) + at;
  const of = (dealt?.done ?? 0) + (dealt?.cards.length ?? 0);
  useEffect(() => {
    if (dealt && !card) open.current = false;
  }, [dealt, card]);

  return (
    <main aria-label="Daily five" className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-gutter">
        <CalendarCheck2 className="size-4.5 shrink-0 text-icon" strokeWidth={1.75} aria-hidden />
        <h1 className="font-sans text-title font-medium text-ink">Daily five</h1>
        <span className="flex-1" />
        {of > 0 && (
          <span
            role="progressbar"
            aria-label="Questions done today"
            aria-valuemin={0}
            aria-valuemax={of}
            aria-valuenow={done}
            className="flex gap-1"
          >
            {Array.from({ length: of }, (_, i) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: the steps differ only by their place
                key={i}
                className={`h-1.5 w-6 rounded-full transition-colors duration-300 ${i < done ? "bg-accent" : i === done ? "bg-line-strong" : "bg-line"}`}
              />
            ))}
          </span>
        )}
      </div>
      <div className="no-hscrollbar min-h-0 flex-1 overflow-y-auto">
        {problem && !dealt ? (
          <p role="alert" className="p-gutter text-ui text-muted">
            {problem}
          </p>
        ) : !dealt ? null : card ? (
          <div className="mx-auto max-w-[46rem] px-gutter py-8">
            <Question
              key={card.id}
              card={card}
              showPaper
              nextLabel={at + 1 < dealt.cards.length ? "Next" : "Finish"}
              onAnswer={(sure, correct) => useCards.getState().answer(card, sure, correct, true)}
              onNext={() => setAt(at + 1)}
              onSkip={
                at + 1 < dealt.cards.length
                  ? () =>
                      setDealt({
                        ...dealt,
                        cards: [...dealt.cards.slice(0, at), ...dealt.cards.slice(at + 1), card],
                      })
                  : undefined
              }
              onOpenSource={(spans) => onOpen(card.paper.id, spans)}
            />
          </div>
        ) : of === 0 ? (
          <EmptyState icon={CalendarCheck2} title="Nothing to ask yet">
            Read a paper for a few minutes, or set questions in its Cards window. Five questions are
            chosen from your papers each day.
          </EmptyState>
        ) : (
          <div className="mx-auto grid max-w-md justify-items-center gap-4 px-gutter py-16 text-center">
            <p className="text-heading text-ink">That is today's {of === 5 ? "five" : of}.</p>
            <p className="text-ui text-muted">Come back tomorrow for more.</p>
            <Calibration />
          </div>
        )}
      </div>
    </main>
  );
}

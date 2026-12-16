"use client";

import { PenLine } from "lucide-react";
import { useRef } from "react";
import { Button } from "@/components/ui/Button";
import { CardsWindow } from "@/components/ui/WindowIcons";
import { askable, KIND, nextDue } from "@/lib/cards";
import { localDay } from "@/lib/reading";
import { useCards } from "@/stores/cards";
import type { PaperRecord } from "@/types/library";
import { BarButton, BarPopover, Facts, ICON } from "./parts";

/** How far the open round of cards is; its details say what is left and offer to have more written. */
export function CardRound({ paper }: { paper: PaperRecord }) {
  const round = useCards((s) => s.rounds[paper.id]);
  const deck = useCards((s) => s.decks[paper.id]);
  const writing = useCards((s) => s.writing[paper.id] ?? false);
  const panel = useRef<HTMLDivElement>(null);
  if (!round || !deck) return null;
  const day = localDay();
  const due = deck.cards.filter((c) => c.memory && askable(c, day));
  const fresh = deck.cards.filter((c) => !c.memory);
  const kinds = [...new Set(fresh.map((c) => KIND[c.kind]))];
  const next = nextDue(deck.cards, day);
  return (
    <BarPopover
      label="Cards in this round"
      align="start"
      panel={panel}
      button={
        <>
          <CardsWindow className={ICON} strokeWidth={1.75} aria-hidden />
          <span
            role="progressbar"
            aria-label="Cards done"
            aria-valuemin={0}
            aria-valuemax={round.of}
            aria-valuenow={round.done}
            className="block h-1 w-16 overflow-hidden rounded-full bg-hover @max-[600px]:hidden"
          >
            <span
              className="block h-full rounded-full bg-accent transition-[width] duration-300"
              style={{ width: `${(round.done / round.of) * 100}%` }}
            />
          </span>
          <span className="text-ink tabular-nums">
            {round.done} of {round.of}
          </span>
        </>
      }
    >
      <Facts
        rows={[
          ["New", String(fresh.length)],
          ["Due again", String(due.length)],
          ["Resting", String(deck.cards.length - fresh.length - due.length)],
          ["Next back", next === null ? null : next === 1 ? "Tomorrow" : `In ${next} days`],
        ]}
      />
      {kinds.length > 0 && (
        <p className="mt-2 border-t border-line pt-2 text-caption text-muted">{kinds.join(", ")}</p>
      )}
      {paper.has_document && (
        <Button
          size="sm"
          className="mt-3 w-full"
          icon={PenLine}
          loading={writing}
          onClick={() => {
            panel.current?.hidePopover();
            void useCards.getState().write(paper.id);
          }}
        >
          {writing ? "Writing questions" : "Write more questions"}
        </Button>
      )}
    </BarPopover>
  );
}

/** Offered until a paper has questions of its own, beyond those its map and terms give. */
export function WriteCards({ paper }: { paper: PaperRecord }) {
  const round = useCards((s) => s.rounds[paper.id]);
  const written = useCards((s) => s.decks[paper.id]?.written);
  const writing = useCards((s) => s.writing[paper.id] ?? false);
  if (!round || written !== false || writing || !paper.has_document) return null;
  return (
    <BarButton
      label="Have questions written from the whole paper"
      className="@max-[760px]:hidden"
      onClick={() => void useCards.getState().write(paper.id)}
    >
      <PenLine className={ICON} strokeWidth={1.75} aria-hidden />
      Write questions
    </BarButton>
  );
}

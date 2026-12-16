import { Check, Play } from "lucide-react";
import { type MouseEvent, useEffect } from "react";
import { MathText } from "@/components/MathText";
import { Button } from "@/components/ui/Button";
import { CardsWindow } from "@/components/ui/WindowIcons";
import { around, KIND } from "@/lib/cards";
import { useCards } from "@/stores/cards";
import type { Card } from "@/types/library";

/** The questions an answer made for the reader, each asked where it is clicked. */
export function Made({ paperId, ids }: { paperId: string; ids: string[] }) {
  const deck = useCards((s) => s.decks[paperId]);
  const loaded = deck !== undefined;
  useEffect(() => {
    const have = new Set(useCards.getState().decks[paperId]?.cards.map((c) => c.id));
    if (ids.some((id) => !have.has(id)))
      useCards
        .getState()
        .load(paperId)
        .catch(() => {});
  }, [paperId, ids]);

  const cards = ids.flatMap((id) => deck?.cards.find((c) => c.id === id) ?? []);
  if (!loaded) return null;
  if (!cards.length)
    return <p className="mb-3 text-ui text-muted">These questions have been removed.</p>;
  const ask = (list: Card[]) => (e: MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    useCards.getState().ask(
      paperId,
      list.map((c) => c.id),
      { x: r.left + r.width / 2, y: r.bottom },
    );
  };
  return (
    <div className="mb-3 overflow-hidden rounded-md border border-line bg-surface">
      <ul aria-label="Questions made for you">
        {cards.map((c) => (
          <li key={c.id} className="border-b border-line">
            <button
              type="button"
              onClick={ask([c])}
              className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-hover"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-caption font-medium text-accent">{KIND[c.kind]}</span>
                <span className="fade-lines-2 block text-ui text-ink">
                  <Asked card={c} />
                </span>
              </span>
              {c.memory?.correct && (
                <Check className="size-4 shrink-0 text-success" aria-label="Answered" />
              )}
            </button>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2 py-1.5 pr-1.5 pl-3 text-caption text-muted">
        <CardsWindow className="size-4 shrink-0" aria-hidden />
        <span className="fade-end min-w-0 flex-1">Questions saved</span>
        {cards.length > 1 && (
          <Button size="sm" icon={Play} onClick={ask(cards)}>
            Ask me all
          </Button>
        )}
      </div>
    </div>
  );
}

/** What a card asks, without giving away what is under the ink. */
function Asked({ card }: { card: Card }) {
  if (card.kind !== "redacted" || !card.passage) return <MathText text={card.prompt} />;
  const [before, after] = around(card.passage, card.answer);
  return (
    <>
      <MathText text={before} />
      <span
        role="img"
        aria-label="hidden words"
        className={`rounded-xs bg-ink px-4 ${after.startsWith(" ") ? "mr-1" : ""}`}
      />
      <MathText text={after} />
    </>
  );
}

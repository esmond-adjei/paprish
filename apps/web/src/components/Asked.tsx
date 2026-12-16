import { MathText } from "@/components/MathText";
import { around } from "@/lib/cards";
import type { Card } from "@/types/library";

/** What a card asks, without giving away what is under the ink. */
export function Asked({ card }: { card: Card }) {
  if (card.kind !== "redacted" || !card.passage) {
    // These kinds ask in the same words each time, so what they ask about tells them apart.
    const about = card.link
      ? card.link[card.link.blank === "source" ? "target" : "source"].label
      : card.forgery && card.choices?.[0];
    return (
      <>
        <MathText text={card.prompt} />
        {about && (
          <span className="text-muted">
            {" "}
            <MathText text={about} />
          </span>
        )}
      </>
    );
  }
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

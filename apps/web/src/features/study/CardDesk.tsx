"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Floating } from "@/components/Floating";
import { useTabActive } from "@/components/TabActions";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { explain } from "@/lib/api";
import { type Draft, useCards } from "@/stores/cards";
import type { Card, SourceSpan } from "@/types/library";
import { Question } from "./Question";

/** The popovers for a paper's cards: a question asked where it was clicked, and a card being made. */
export function CardDesk({
  paperId,
  onOpenSource,
}: {
  paperId: string;
  onOpenSource?: (spans: SourceSpan[]) => void;
}) {
  const active = useTabActive();
  const asking = useCards((s) => (s.asking?.paperId === paperId ? s.asking : null));
  const draft = useCards((s) => (s.draft?.paperId === paperId ? s.draft : null));
  const cards = useCards((s) => s.decks[paperId]?.cards);
  const [at, setAt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new set of cards starts from its first
  useEffect(() => setAt(0), [asking]);

  useEffect(() => {
    if (!active || (!asking && !draft)) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      useCards.getState().close();
    };
    // Caught first, so the same press does not also clear the map's selection behind it.
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [active, asking, draft]);

  if (!active) return null;
  if (draft) return <Make key={`${draft.at.x},${draft.at.y}`} draft={draft} />;
  const card = asking && cards?.find((c) => c.id === asking.ids[at]);
  if (!asking || !card) return null;
  return (
    <Ask
      key={card.id}
      card={card}
      at={asking.at}
      last={at + 1 >= asking.ids.length}
      onNext={() => setAt(at + 1)}
      onOpenSource={onOpenSource}
    />
  );
}

function Ask({
  card,
  at,
  last,
  onNext,
  onOpenSource,
}: {
  card: Card;
  at: Draft["at"];
  last: boolean;
  onNext: () => void;
  onOpenSource?: (spans: SourceSpan[]) => void;
}) {
  const { close, answer } = useCards.getState();
  return (
    <Floating at={at} width={400} role="dialog" aria-label="Question">
      <div className="relative max-h-[min(36rem,80vh)] overflow-y-auto p-4">
        <span className="absolute top-2 right-2 z-1">
          <IconButton icon={X} size="sm" label="Close" shortcut="Esc" onClick={close} />
        </span>
        <Question
          card={card}
          nextLabel={last ? "Done" : "Next"}
          onAnswer={(sure, correct) => answer(card, sure, correct)}
          onNext={last ? close : onNext}
          onSkip={last ? undefined : onNext}
          onOpenSource={onOpenSource}
        />
      </div>
    </Floating>
  );
}

function Make({ draft }: { draft: Draft }) {
  const [prompt, setPrompt] = useState(draft.prompt ?? "");
  const [answer, setAnswer] = useState(draft.answer ?? "");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const front = useRef<HTMLTextAreaElement>(null);
  useEffect(() => front.current?.focus({ preventScroll: true }), []);
  const save = async () => {
    setSaving(true);
    try {
      await useCards.getState().make(draft, prompt.trim(), answer.trim());
    } catch (e) {
      setProblem(explain(e));
      setSaving(false);
    }
  };
  const field =
    "block w-full resize-none rounded-sm border border-edge bg-surface p-2.5 text-ui text-ink outline-none placeholder:text-muted focus:border-accent";
  return (
    <Floating at={draft.at} width={360} role="dialog" aria-label="Make a card">
      <form
        className="grid max-h-[min(36rem,80vh)] gap-3 overflow-y-auto p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="flex items-center">
          <h2 className="flex-1 font-sans text-ui font-medium text-ink">Make a card</h2>
          <IconButton
            icon={X}
            size="sm"
            label="Close"
            shortcut="Esc"
            onClick={useCards.getState().close}
          />
        </div>
        {draft.image && (
          // biome-ignore lint/performance/noImgElement: a data URL cut in the browser, which next/image cannot optimise
          <img
            src={draft.image}
            alt="Cut from the paper"
            className="max-h-40 w-full rounded-sm border border-line bg-white object-contain p-1"
          />
        )}
        <label className="grid gap-1 text-caption text-muted">
          Question
          <textarea
            ref={front}
            rows={2}
            maxLength={500}
            placeholder={draft.image ? "What does this show?" : "What should this remind you of?"}
            className={field}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
        </label>
        <label className="grid gap-1 text-caption text-muted">
          Answer
          <textarea
            rows={4}
            maxLength={6000}
            className={field}
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
          />
        </label>
        {problem && (
          <p role="alert" className="text-caption text-danger">
            {problem}
          </p>
        )}
        <Button
          type="submit"
          variant="primary"
          loading={saving}
          disabled={!prompt.trim() || (!answer.trim() && !draft.image)}
        >
          Save card
        </Button>
      </form>
    </Floating>
  );
}

"use client";

import { PenLine, Plus } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Menu } from "@/components/Menu";
import { PanelEmpty } from "@/components/PanelEmpty";
import { PanelHeader } from "@/components/PanelHeader";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { explain } from "@/lib/api";
import { askable, nextDue } from "@/lib/cards";
import { useCards } from "@/stores/cards";
import type { Card, Deck, SourceSpan } from "@/types/library";
import { Calibration } from "./Calibration";
import { Question } from "./Question";
import { CardActions, type Editing, QuestionList } from "./QuestionList";
import { useDay } from "./useDay";

const later = (days: number | null) =>
  days === null
    ? ""
    : days === 1
      ? "The next cards are due tomorrow."
      : `The next cards are due in ${days} days.`;

/** A round of cards: the ones to ask, in order, with a missed card asked once more at the end. */
interface Round {
  day: string;
  queue: string[];
  done: number;
  again: ReadonlySet<string>;
  skipped: ReadonlySet<string>;
}

const roundOf = (cards: Card[], day: string): Round => ({
  day,
  queue: cards.map((c) => c.id),
  done: 0,
  again: new Set(),
  skipped: new Set(),
});

type View = "ask" | "list";
const VIEWS: { value: View; label: string }[] = [
  { value: "ask", label: "Practice" },
  { value: "list", label: "All questions" },
];

/** One paper's questions: a round of those due, and the list of all of them. */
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
  const [problem, setProblem] = useState<string | null>(null);
  const [view, setView] = useState<View>("ask");
  const [editing, setEditing] = useState<Editing>(null);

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

  if (!deck) return <PanelEmpty>{problem ?? "Gathering the cards."}</PanelEmpty>;
  const edit = (id: Editing) => {
    setEditing(id);
    if (id) setView("list");
  };
  return (
    <section aria-label="Cards" className="flex size-full min-h-0 flex-col">
      <PanelHeader className="gap-1 pr-1 pl-2">
        <SegmentedControl label="Show" size="sm" options={VIEWS} value={view} onChange={setView} />
        <span className="flex-1" />
        <IconButton icon={Plus} size="sm" label="Add a question" onClick={() => edit("new")} />
      </PanelHeader>
      <div className="min-h-0 flex-1">
        {/* Kept while the list shows, so the round and a half-written answer are not lost. */}
        <div className="size-full" hidden={view !== "ask"}>
          <Practice
            paperId={paperId}
            deck={deck}
            readable={readable}
            onEdit={edit}
            onOpenSource={onOpenSource}
          />
        </div>
        {view === "list" && (
          <QuestionList
            paperId={paperId}
            deck={deck}
            editing={editing}
            onEdit={edit}
            onOpenSource={onOpenSource}
          />
        )}
      </div>
    </section>
  );
}

/** Test yourself on one paper, with cards brought back on a widening schedule. */
function Practice({
  paperId,
  deck,
  readable,
  onEdit,
  onOpenSource,
}: {
  paperId: string;
  deck: Deck;
  readable: boolean;
  onEdit: (id: Editing) => void;
  onOpenSource?: (spans: SourceSpan[]) => void;
}) {
  const writing = useCards((s) => s.writing[paperId] ?? false);
  const [round, setRound] = useState<Round | null>(null);
  const day = useDay();

  const byId = useMemo(() => new Map(deck.cards.map((c) => [c.id, c])), [deck]);
  const finished = round?.queue.length === 0;
  // A round starts once a day, after any still under way; cards written or made meanwhile join its end.
  useEffect(() => {
    const ready = deck.cards.filter((c) => askable(c, day));
    setRound((was) => {
      if (!was || (finished && was.day !== day)) return roundOf(ready, day);
      const known = new Set([...was.queue, ...was.skipped]);
      const fresh = ready.filter((c) => !known.has(c.id) && !c.memory).map((c) => c.id);
      const queue = [...was.queue.filter((id) => byId.has(id)), ...fresh];
      return queue.join() === was.queue.join() ? was : { ...was, queue };
    });
  }, [deck, byId, day, finished]);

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
      {writing ? "Setting questions" : deck.written ? "Set more questions" : "Set questions"}
    </Button>
  );

  if (!round) return null;
  if (!deck.cards.length)
    return (
      <Centre>
        <p className="max-w-xs text-ui text-muted">
          {readable
            ? "Have questions set from this paper, ask for some in the chat, or make your own from a highlight or a figure."
            : "Questions can be set once the paper has been processed."}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          {writer}
          <Button icon={Plus} onClick={() => onEdit("new")}>
            Add a question
          </Button>
        </div>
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
        <Button variant="primary" onClick={() => setRound(roundOf(passed, day))}>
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
          <Button onClick={() => setRound(roundOf(deck.cards, day))}>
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
      const skipped = new Set([...r.skipped].filter((id) => id !== card.id));
      return missed
        ? { ...r, skipped, queue: [...rest, card.id], again: new Set([...r.again, card.id]) }
        : { ...r, skipped, queue: rest, done: r.done + 1 };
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
    <div className="flex size-full flex-col gap-5 overflow-auto bg-page px-[max(1rem,calc(50%-23rem))] py-4">
      <div className="rounded-md border border-line bg-surface p-5">
        <Question
          key={`${card.id}:${round.again.has(card.id)}`}
          card={card}
          onAnswer={(sure, correct) => useCards.getState().answer(card, sure, correct)}
          onNext={next}
          onSkip={skip}
          onOpenSource={onOpenSource}
          action={
            <Menu label="Actions for this question" size="sm">
              {(item) => <CardActions card={card} item={item} onEdit={() => onEdit(card.id)} />}
            </Menu>
          }
        />
      </div>
    </div>
  );
}

const Centre = ({ children }: { children: ReactNode }) => (
  <div className="grid size-full place-items-center overflow-auto bg-page px-8 py-6 text-center">
    <div className="grid w-full max-w-md justify-items-center gap-4">{children}</div>
  </div>
);

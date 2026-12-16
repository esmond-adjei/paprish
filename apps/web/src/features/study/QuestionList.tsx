"use client";

import { Archive, ArchiveRestore, Check, Pencil, Play, Trash2 } from "lucide-react";
import { useState } from "react";
import { Asked } from "@/components/Asked";
import { Markdown } from "@/components/Markdown";
import { MathText } from "@/components/MathText";
import { Menu, menuDanger } from "@/components/Menu";
import { SearchField } from "@/components/ui/Field";
import { daysBetween, grouped, KIND } from "@/lib/cards";
import { localDay } from "@/lib/reading";
import { useCards } from "@/stores/cards";
import type { Card, Deck, SourceSpan } from "@/types/library";
import { CardForm } from "./CardForm";
import { Cited } from "./Cited";
import { Pictures } from "./Question";

/** Which question is being written or changed: a card's id, or "new". */
export type Editing = string | null;

const ICON = "size-4 text-icon";

/** Edit, archive and delete, the same from the list and from the question being asked. */
export function CardActions({
  card,
  item,
  onEdit,
}: {
  card: Card;
  item: string;
  onEdit: () => void;
}) {
  const { archive, remove } = useCards.getState();
  return (
    <>
      <button type="button" className={item} onClick={onEdit}>
        <Pencil className={ICON} /> Edit
      </button>
      <button type="button" className={item} onClick={() => void archive(card, !card.archived)}>
        {card.archived ? <ArchiveRestore className={ICON} /> : <Archive className={ICON} />}
        {card.archived ? "Restore" : "Archive"}
      </button>
      <button type="button" className={menuDanger(item)} onClick={() => void remove(card)}>
        <Trash2 className={ICON} /> Delete
      </button>
    </>
  );
}

/** Every question of a paper, to look through and manage. */
export function QuestionList({
  paperId,
  deck,
  editing,
  onEdit,
  onOpenSource,
}: {
  paperId: string;
  deck: Deck;
  editing: Editing;
  onEdit: (id: Editing) => void;
  onOpenSource?: (spans: SourceSpan[]) => void;
}) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const day = localDay();
  const groups = grouped(deck, day, search);
  const { add, edit } = useCards.getState();
  const total = deck.cards.length + (deck.daily?.length ?? 0) + (deck.archived?.length ?? 0);
  return (
    <div
      data-search-scope
      className="grid size-full content-start gap-5 overflow-auto bg-page px-[max(1rem,calc(50%-23rem))] py-4"
    >
      {editing === "new" && (
        <div className="rounded-md border border-line-strong bg-surface p-4">
          <CardForm
            card={null}
            onSave={(e) => add(paperId, e.prompt ?? "", e.answer ?? "")}
            onClose={() => onEdit(null)}
          />
        </div>
      )}
      {total > 0 && (
        <SearchField
          label="Search questions"
          plain
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      )}
      {!groups.length && (editing !== "new" || total > 0) && (
        <p className="py-6 text-center text-ui text-muted">
          {total ? "No question matches." : "No questions yet."}
        </p>
      )}
      {groups.map((g) => (
        <section key={g.name} aria-label={g.name} className="grid min-w-0 gap-2">
          <h3 className="flex items-baseline gap-2 font-sans text-caption font-medium text-ink">
            {g.name}
            <span className="font-normal text-muted tabular-nums">{g.cards.length}</span>
          </h3>
          <ul className="divide-y divide-line rounded-md border border-line bg-surface">
            {g.cards.map((c) => (
              <li key={c.id} className="group min-w-0">
                {editing === c.id ? (
                  <div className="grid gap-3 p-4">
                    <p className="text-caption font-medium text-accent">{KIND[c.kind]}</p>
                    <CardForm card={c} onSave={(e) => edit(c, e)} onClose={() => onEdit(null)} />
                  </div>
                ) : (
                  <Row
                    card={c}
                    day={day}
                    open={open === c.id}
                    onToggle={() => setOpen(open === c.id ? null : c.id)}
                    onEdit={() => onEdit(c.id)}
                    onOpenSource={onOpenSource}
                  />
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

const when = (card: Card, day: string) => {
  const days = card.memory && !card.archived ? daysBetween(day, card.memory.due) : 0;
  return days <= 0 ? null : days === 1 ? "Due tomorrow" : `Due in ${days} days`;
};

function Row({
  card,
  day,
  open,
  onToggle,
  onEdit,
  onOpenSource,
}: {
  card: Card;
  day: string;
  open: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onOpenSource?: (spans: SourceSpan[]) => void;
}) {
  const due = when(card, day);
  return (
    <>
      <div className="flex items-start gap-1 pr-1.5">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="min-w-0 flex-1 rounded-md px-4 py-2.5 text-left"
        >
          <span className="flex items-baseline gap-2 text-caption">
            <span className="font-medium text-accent">{KIND[card.kind]}</span>
            {due && <span className="text-muted">{due}</span>}
          </span>
          <span
            className={`mt-0.5 block text-ui ${open ? "" : "fade-lines-2"} ${card.archived ? "text-muted" : "text-ink"}`}
          >
            <Asked card={card} />
          </span>
        </button>
        <span className="pt-1.5">
          <Menu label="Actions for this question" size="sm">
            {(item) => (
              <>
                {!card.archived && card.kind !== "versus" && (
                  <button
                    type="button"
                    className={item}
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      useCards
                        .getState()
                        .ask(card.paper.id, [card.id], { x: r.left + r.width / 2, y: r.top });
                    }}
                  >
                    <Play className={ICON} /> Ask now
                  </button>
                )}
                <CardActions card={card} item={item} onEdit={onEdit} />
              </>
            )}
          </Menu>
        </span>
      </div>
      {open && <Answer card={card} onOpenSource={onOpenSource} />}
    </>
  );
}

/** What a question's answer is, with its pictures and where it comes from. */
function Answer({
  card,
  onOpenSource,
}: {
  card: Card;
  onOpenSource?: (spans: SourceSpan[]) => void;
}) {
  const spans = card.spans?.filter((s) => s.bboxes?.length) ?? [];
  return (
    <div className="grid min-w-0 gap-3 px-4 pb-4 text-ui text-body">
      {card.choices?.length ? (
        <ul className="grid gap-1">
          {card.choices.map((c) => (
            <li key={c} className={`flex gap-2 ${c === card.answer ? "text-ink" : "text-muted"}`}>
              {c === card.answer ? (
                <Check aria-label="The answer" className="mt-0.5 size-4 shrink-0 text-success" />
              ) : (
                <span className="size-4 shrink-0" />
              )}
              <span className="min-w-0">
                <MathText text={c} />
              </span>
            </li>
          ))}
        </ul>
      ) : card.points?.length ? (
        <ul className="grid list-disc gap-1 pl-5 marker:text-accent">
          {card.points.map((p) => (
            <li key={p}>
              <MathText text={p} />
            </li>
          ))}
        </ul>
      ) : card.kind === "own" ? (
        <Markdown text={card.answer} cite={() => null} />
      ) : (
        card.answer && (
          <p className="font-medium text-ink">
            <MathText text={card.answer} />
          </p>
        )
      )}
      {card.forgery && (
        <p>
          The paper says “<MathText text={card.forgery.was} />
          ”, not “
          <MathText text={card.forgery.now} />
          ”.
        </p>
      )}
      {card.why && (
        <p>
          <Cited text={card.why} cites={card.cites ?? []} onOpenSource={onOpenSource} />
        </p>
      )}
      <Pictures card={card} after={false} shown />
      <Pictures card={card} after shown />
      {spans.length > 0 && onOpenSource && (
        <button
          type="button"
          className="justify-self-start text-caption text-accent underline-offset-2 hover:underline"
          onClick={() => onOpenSource(spans)}
        >
          Show the source in the paper
        </button>
      )}
    </div>
  );
}

"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { Asked } from "@/components/Asked";
import { Button } from "@/components/ui/Button";
import { explain } from "@/lib/api";
import { numbered, unnumbered } from "@/lib/cards";
import type { Card, CardEdit } from "@/types/library";

const lines = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

type Field = "prompt" | "answer" | "accept" | "wrong" | "points" | "why";

const FIELDS: Record<Card["kind"], Field[]> = {
  redacted: ["answer", "accept"],
  term: ["prompt", "answer", "accept"],
  result: ["prompt", "answer", "wrong", "why"],
  figure: ["prompt", "answer", "wrong", "why"],
  defend: ["prompt", "points"],
  // Their answers are tied to the map or to the altered sentence.
  link: ["prompt", "why"],
  forgery: ["prompt", "why"],
  versus: ["prompt"],
  own: ["prompt", "answer"],
};

const LABEL: Record<Field, string> = {
  prompt: "Question",
  answer: "Answer",
  accept: "Other accepted answers, one per line",
  wrong: "Wrong choices, one per line",
  points: "Points a good answer makes, one per line",
  why: "Explanation",
};

const label = (kind: Card["kind"], field: Field) =>
  kind === "redacted" && field === "answer"
    ? "Hidden words"
    : kind === "versus"
      ? "Statement true of this paper"
      : LABEL[field];

const start = (card: Card | null): Record<Field, string> => ({
  prompt: card?.prompt ?? "",
  answer: card?.answer ?? "",
  accept: (card?.accept ?? []).filter((a) => a !== card?.answer).join("\n"),
  wrong: (card?.choices ?? []).filter((c) => c !== card?.answer).join("\n"),
  points: (card?.points ?? []).join("\n"),
  why: numbered(card?.why ?? "", card?.cites ?? []),
});

/** Only what was changed, so a save leaves the rest of the card alone. */
function changes(card: Card, was: Record<Field, string>, now: Record<Field, string>): CardEdit {
  const edit: CardEdit = {};
  const changed = (f: Field) => FIELDS[card.kind].includes(f) && was[f] !== now[f];
  if (changed("prompt")) edit.prompt = now.prompt.trim();
  if (changed("answer")) edit.answer = now.answer.trim();
  if (changed("accept")) edit.accept = lines(now.accept);
  if (changed("points")) edit.points = lines(now.points);
  if (changed("why")) edit.why = unnumbered(now.why, card.cites ?? []);
  if (card.choices?.length && (changed("wrong") || changed("answer"))) {
    const wrong = lines(now.wrong);
    edit.choices = wrong.toSpliced(card.choices.indexOf(card.answer), 0, now.answer.trim());
  }
  return edit;
}

/** Writes a new question, or changes one; each kind shows only what can be changed in it. */
export function CardForm({
  card,
  onSave,
  onClose,
}: {
  card: Card | null;
  onSave: (edit: CardEdit) => Promise<void>;
  onClose: () => void;
}) {
  const [was] = useState(() => start(card));
  const [now, setNow] = useState(was);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => form.current?.querySelector("textarea")?.focus(), []);

  const kind = card?.kind ?? "own";
  const fields = FIELDS[kind];
  const needed = fields.filter(
    (f) => f !== "accept" && f !== "why" && !(f === "answer" && card?.picture),
  );
  const ready = needed.every((f) => now[f].trim());

  const save = async () => {
    const edit = card
      ? changes(card, was, now)
      : { prompt: now.prompt.trim(), answer: now.answer.trim() };
    if (!Object.keys(edit).length) return onClose();
    setSaving(true);
    try {
      await onSave(edit);
      onClose();
    } catch (e) {
      setProblem(explain(e));
      setSaving(false);
    }
  };

  return (
    <form
      ref={form}
      aria-label={card ? "Edit question" : "Add a question"}
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && ready && !saving) {
          e.preventDefault();
          void save();
        }
      }}
    >
      {card?.kind === "redacted" && (
        <p className="font-serif text-ui text-body">
          <Asked card={card} />
        </p>
      )}
      {fields.map((f) => (
        <Area key={f} value={now[f]} onChange={(v) => setNow({ ...now, [f]: v })}>
          {label(kind, f)}
        </Area>
      ))}
      {problem && (
        <p role="alert" className="text-caption text-danger">
          {problem}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button size="sm" type="submit" variant="primary" loading={saving} disabled={!ready}>
          {card ? "Save" : "Add question"}
        </Button>
      </div>
    </form>
  );
}

const Area = ({
  value,
  onChange,
  children,
}: {
  value: string;
  onChange: (v: string) => void;
  children: ReactNode;
}) => (
  <label className="grid gap-1 text-caption text-muted">
    {children}
    <textarea
      rows={1}
      className="field-sizing-content block max-h-60 w-full resize-none rounded-sm border border-edge bg-surface px-2.5 py-1.5 text-ui text-ink outline-none focus:border-accent"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  </label>
);

"use client";

import { MessageSquareText, NotebookPen, Plus, Sparkles, Trash2, Volume2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Floating, type Point } from "@/components/Floating";
import { MathText } from "@/components/MathText";
import { IconButton } from "@/components/ui/IconButton";
import { ink } from "@/lib/palette";
import type { BibEntry } from "@/types/docmodel";
import type { Annotation, Term } from "@/types/library";
import { COLOURS, type Colour } from "./highlights";
import type { Selected } from "./pdfView";

const Swatches = ({ value, onPick }: { value?: Colour; onPick: (colour: Colour) => void }) => (
  <>
    {COLOURS.map((c) => (
      <button
        key={c}
        type="button"
        aria-label={`Highlight in ${c}`}
        aria-pressed={value === c}
        className="flex size-control items-center justify-center hover:bg-hover"
        onClick={() => onPick(c)}
      >
        <span
          className={`size-4 rounded-full ${value === c ? "outline-2 outline-offset-2 outline-accent" : ""}`}
          style={{ background: ink(c) }}
        />
      </button>
    ))}
  </>
);

export function SelectionBar({
  selected,
  onHighlight,
  onToNotes,
  onExplain,
  onListen,
}: {
  selected: Selected;
  onHighlight: (colour: Colour, note: boolean) => void;
  onToNotes: () => void;
  onExplain?: () => void;
  onListen?: () => void;
}) {
  return (
    <Floating
      at={selected}
      width={252 + 92 + (onExplain ? 84 : 0) + (onListen ? 84 : 0)}
      role="toolbar"
      aria-label="Highlight the selection"
      // Keeps the text selected while a button is pressed.
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="flex items-center p-1">
        <Swatches onPick={(c) => onHighlight(c, false)} />
        <button
          type="button"
          className="ml-1 flex h-8 flex-1 items-center justify-center gap-1.5 border-l border-line text-caption text-ink hover:bg-hover"
          onClick={() => onHighlight("yellow", true)}
        >
          <MessageSquareText className="size-4" strokeWidth={1.75} /> Note
        </button>
        <button
          type="button"
          className="flex h-8 flex-1 items-center justify-center gap-1.5 border-l border-line text-caption text-ink hover:bg-hover"
          onClick={onToNotes}
        >
          <NotebookPen className="size-4" strokeWidth={1.75} /> To notes
        </button>
        {onExplain && (
          <button
            type="button"
            className="flex h-8 flex-1 items-center justify-center gap-1.5 border-l border-line text-caption text-ink hover:bg-hover"
            onClick={onExplain}
          >
            <Sparkles className="size-4" strokeWidth={1.75} /> Explain
          </button>
        )}
        {onListen && (
          <button
            type="button"
            className="flex h-8 flex-1 items-center justify-center gap-1.5 border-l border-line text-caption text-ink hover:bg-hover"
            onClick={onListen}
          >
            <Volume2 className="size-4" strokeWidth={1.75} /> Listen
          </button>
        )}
      </div>
    </Floating>
  );
}

export function NoteCard({
  note,
  at,
  onSave,
  onColour,
  onDelete,
  onClose,
}: {
  note: Annotation;
  at: Point;
  onSave: (comment: string) => void;
  onColour: (colour: Colour) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(note.comment ?? "");
  const box = useRef<HTMLTextAreaElement>(null);
  const saved = useRef(note.comment ?? "");
  const latest = useRef({ text, onSave });

  useEffect(() => {
    latest.current = { text, onSave };
  });
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
    // Closing the card in any way keeps what was typed.
    return () => {
      if (latest.current.text !== saved.current) latest.current.onSave(latest.current.text);
    };
  }, []);

  return (
    <Floating at={at} width={300} role="dialog" aria-label="Your note" data-testid="note">
      <div className="flex items-center border-b border-line p-1">
        <Swatches value={note.color} onPick={onColour} />
        <span className="flex-1" />
        <IconButton
          icon={Trash2}
          label="Delete highlight"
          danger
          onClick={() => {
            saved.current = text;
            onDelete();
          }}
        />
        <IconButton icon={X} label="Close note" shortcut="Esc" onClick={onClose} />
      </div>
      <textarea
        ref={box}
        className="block h-24 w-full resize-none bg-transparent p-3 text-ui text-ink outline-none placeholder:text-muted"
        placeholder="Write a note"
        aria-label="Note"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          onClose();
        }}
      />
    </Floating>
  );
}

export function CitationCard({
  entries,
  at,
  onEnter,
  onLeave,
  onAdd,
  onShow,
}: {
  entries: BibEntry[];
  at: Point;
  onEnter: () => void;
  onLeave: () => void;
  onAdd: (arxivId: string) => void;
  onShow: (entry: BibEntry) => void;
}) {
  const link = "text-accent underline-offset-2 hover:underline";
  return (
    <Floating
      at={at}
      width={340}
      role="tooltip"
      data-testid="citation"
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
    >
      {entries.map((b) => (
        <div key={b.id} className="px-4 py-3">
          <p className="text-ui leading-snug font-medium text-ink">
            {b.title ?? b.raw ?? "Untitled reference"}
          </p>
          <p className="mt-1 text-caption text-muted">
            {[
              b.authors?.slice(0, 3).join(", ") + ((b.authors?.length ?? 0) > 3 ? " et al." : ""),
              b.venue,
              b.year,
            ]
              .filter(Boolean)
              .join(", ")}
          </p>
          <p className="mt-2 flex flex-wrap gap-x-4 text-caption">
            {b.arxiv_id && (
              <button
                type="button"
                className={`${link} flex items-center gap-1`}
                onClick={() => onAdd(b.arxiv_id ?? "")}
              >
                <Plus className="size-3.5" /> Add to library
              </button>
            )}
            {b.doi && (
              <a
                className={link}
                href={`https://doi.org/${b.doi}`}
                target="_blank"
                rel="noreferrer"
              >
                Publisher page
              </a>
            )}
            {(b.bboxes?.length ?? 0) > 0 && (
              <button type="button" className={link} onClick={() => onShow(b)}>
                See in the reference list
              </button>
            )}
          </p>
        </div>
      ))}
    </Floating>
  );
}

export function TermCard({
  term,
  page,
  at,
  onEnter,
  onLeave,
  onShow,
}: {
  term: Term;
  /** Where the paper explains it, when it does. */
  page: number | null;
  at: Point;
  onEnter: () => void;
  onLeave: () => void;
  onShow: () => void;
}) {
  return (
    <Floating
      at={at}
      width={320}
      role="tooltip"
      data-testid="term"
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
    >
      <div className="px-4 py-3">
        <p className="text-ui font-medium text-ink">
          <MathText text={term.term} />
        </p>
        <p className="mt-1 text-ui leading-snug text-body">
          <MathText text={term.meaning} />
        </p>
        {page !== null && (
          <button
            type="button"
            className="mt-2 text-caption text-accent underline-offset-2 hover:underline"
            onClick={onShow}
          >
            Explained on page {page}
          </button>
        )}
      </div>
    </Floating>
  );
}

export function TopicCard({
  label,
  summary,
  colour,
  at,
  onShow,
  onClose,
}: {
  label: string;
  summary?: string | null;
  colour: string;
  at: Point;
  onShow: () => void;
  onClose: () => void;
}) {
  return (
    <Floating at={at} width={320} role="dialog" aria-label="Topic" data-testid="topic-card">
      <div className="flex gap-2 py-3 pr-2 pl-4">
        <span className="mt-[7px] size-2 shrink-0 rounded-full" style={{ background: colour }} />
        <div className="min-w-0 flex-1">
          <p className="text-ui leading-snug font-medium text-ink">
            <MathText text={label} />
          </p>
          {summary && (
            <p className="mt-1 text-caption text-body">
              <MathText text={summary} />
            </p>
          )}
          <button
            type="button"
            className="mt-2 text-caption text-accent underline-offset-2 hover:underline"
            onClick={onShow}
          >
            Show on the map
          </button>
        </div>
        <IconButton icon={X} label="Close" shortcut="Esc" onClick={onClose} />
      </div>
    </Floating>
  );
}

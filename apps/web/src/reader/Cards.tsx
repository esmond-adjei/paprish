"use client";

import { MessageSquareText, Plus, Sparkles, Trash2, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { BibEntry } from "@/types/docmodel";
import type { Annotation, Term } from "@/types/library";
import { MathText } from "@/ui/MathText";
import { OnTop } from "@/ui/OnTop";
import { COLOURS, type Colour, ink } from "./highlights";
import type { Selected } from "./pdfView";

export interface Point {
  x: number;
  y: number;
}

/** A card beside a point on screen, moved to stay inside the window. */
function Floating({
  at,
  width,
  children,
  ...rest
}: {
  at: Point;
  width: number;
  children: ReactNode;
} & React.HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: at.x, top: at.y + 10 });
  useEffect(() => {
    const h = ref.current?.offsetHeight ?? 0;
    const below = at.y + 10 + h < window.innerHeight - 8;
    setPos({
      left: Math.max(8, Math.min(at.x - width / 2, window.innerWidth - width - 8)),
      top: below ? at.y + 10 : Math.max(8, at.y - h - 22),
    });
  }, [at.x, at.y, width]);
  return (
    <OnTop>
      <div
        ref={ref}
        className="fixed z-50 border border-line-strong bg-surface"
        style={{ ...pos, width }}
        {...rest}
      >
        {children}
      </div>
    </OnTop>
  );
}

const Swatches = ({ value, onPick }: { value?: Colour; onPick: (colour: Colour) => void }) => (
  <>
    {COLOURS.map((c) => (
      <button
        key={c}
        type="button"
        aria-label={`Highlight in ${c}`}
        aria-pressed={value === c}
        title={c[0]?.toUpperCase() + c.slice(1)}
        className="flex size-8 items-center justify-center hover:bg-hover"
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
  onExplain,
}: {
  selected: Selected;
  onHighlight: (colour: Colour, note: boolean) => void;
  onExplain?: () => void;
}) {
  return (
    <Floating
      at={selected}
      width={onExplain ? 336 : 252}
      role="toolbar"
      aria-label="Highlight the selection"
      // Keeps the text selected while a button is pressed.
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="flex items-center p-1">
        <Swatches onPick={(c) => onHighlight(c, false)} />
        <button
          type="button"
          className="ml-1 flex h-8 flex-1 items-center justify-center gap-1.5 border-l border-line text-[13px] text-ink hover:bg-hover"
          onClick={() => onHighlight("yellow", true)}
        >
          <MessageSquareText className="size-4" strokeWidth={1.75} /> Note
        </button>
        {onExplain && (
          <button
            type="button"
            className="flex h-8 flex-1 items-center justify-center gap-1.5 border-l border-line text-[13px] text-ink hover:bg-hover"
            onClick={onExplain}
          >
            <Sparkles className="size-4" strokeWidth={1.75} /> Explain
          </button>
        )}
      </div>
    </Floating>
  );
}

const iconBtn = "flex size-8 items-center justify-center text-icon hover:bg-hover hover:text-ink";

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
        <button
          type="button"
          className={iconBtn}
          aria-label="Delete highlight"
          title="Delete"
          onClick={() => {
            saved.current = text;
            onDelete();
          }}
        >
          <Trash2 className="size-4" strokeWidth={1.75} />
        </button>
        <button type="button" className={iconBtn} aria-label="Close note" onClick={onClose}>
          <X className="size-4" strokeWidth={1.75} />
        </button>
      </div>
      <textarea
        ref={box}
        className="block h-24 w-full resize-none bg-transparent p-3 text-[14px] text-ink outline-none placeholder:text-muted"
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
          <p className="text-[14px] leading-snug font-medium text-ink">
            {b.title ?? b.raw ?? "Untitled reference"}
          </p>
          <p className="mt-1 text-[13px] text-muted">
            {[
              b.authors?.slice(0, 3).join(", ") + ((b.authors?.length ?? 0) > 3 ? " et al." : ""),
              b.venue,
              b.year,
            ]
              .filter(Boolean)
              .join(", ")}
          </p>
          <p className="mt-2 flex flex-wrap gap-x-4 text-[13px]">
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
        <p className="text-[14px] font-medium text-ink">{term.term}</p>
        <p className="mt-1 text-[14px] leading-snug text-body">{term.meaning}</p>
        {page !== null && (
          <button
            type="button"
            className="mt-2 text-[13px] text-accent underline-offset-2 hover:underline"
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
          <p className="text-[14px] leading-snug font-medium text-ink">
            <MathText text={label} />
          </p>
          {summary && (
            <p className="mt-1 text-[13px] text-body">
              <MathText text={summary} />
            </p>
          )}
          <button
            type="button"
            className="mt-2 text-[13px] text-accent underline-offset-2 hover:underline"
            onClick={onShow}
          >
            Show on the map
          </button>
        </div>
        <button type="button" className={iconBtn} aria-label="Close" onClick={onClose}>
          <X className="size-4" strokeWidth={1.75} />
        </button>
      </div>
    </Floating>
  );
}

/** The sentence a chat answer cites, shown beside its number. */
export function SourceCard({
  id,
  cite,
  quote,
  page,
  section,
  at,
  canOpen,
  onEnter,
  onLeave,
}: {
  id: string;
  cite: number;
  quote: string;
  page: number;
  section?: string | null;
  at: Point;
  canOpen: boolean;
  onEnter: () => void;
  onLeave: () => void;
}) {
  return (
    <Floating
      at={at}
      width={360}
      id={id}
      role="tooltip"
      data-testid="source-card"
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
    >
      <div className="px-4 py-3">
        <p className="text-[12px] text-muted">
          Source {cite}, page {page}
          {section ? `, ${section}` : ""}
        </p>
        <blockquote className="mt-2 line-clamp-[10] font-serif text-[15px] leading-relaxed text-ink">
          “{quote}”
        </blockquote>
        {canOpen && (
          <p className="mt-2 text-[12px] text-muted">Click the number to see it in the PDF.</p>
        )}
      </div>
    </Floating>
  );
}

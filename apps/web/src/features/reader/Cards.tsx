"use client";

import {
  Check,
  Copy,
  Download,
  type LucideIcon,
  MessageSquareText,
  Plus,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { type MouseEvent, useEffect, useRef, useState } from "react";
import { Floating, type Point } from "@/components/Floating";
import { MathText } from "@/components/MathText";
import { OnTop } from "@/components/OnTop";
import { IconButton } from "@/components/ui/IconButton";
import { CardsWindow, NotesWindow, PaperChat } from "@/components/ui/WindowIcons";
import { ink } from "@/lib/palette";
import { unsaved } from "@/stores/annotations";
import type { BibEntry } from "@/types/docmodel";
import type { Annotation, Term } from "@/types/library";
import type { Box } from "./Cutter";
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

/** One row of a floating menu: an icon and what it does. */
function Action({
  icon: Icon,
  label,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  onClick: (e: MouseEvent<HTMLElement>) => void;
}) {
  return (
    <button
      type="button"
      className="flex h-8 w-full items-center gap-2.5 rounded-xs px-2.5 text-left text-ui text-ink hover:bg-hover"
      onClick={onClick}
    >
      <Icon className="size-4 shrink-0 text-icon" strokeWidth={1.75} aria-hidden />
      {label}
    </button>
  );
}

function CopyAction({ text, image }: { text?: string; image?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(t);
  }, [copied]);
  return (
    <Action
      icon={copied ? Check : Copy}
      label={copied ? "Copied" : image ? "Copy image" : "Copy"}
      onClick={(e) => {
        // Only the window in focus may write to the clipboard.
        const { clipboard } = (e.currentTarget.ownerDocument.defaultView ?? window).navigator;
        const copying = image
          ? fetch(image)
              .then((r) => r.blob())
              .then((blob) => clipboard.write([new ClipboardItem({ [blob.type]: blob })]))
          : clipboard.writeText(text ?? "");
        void copying.then(() => setCopied(true));
      }}
    />
  );
}

const MENU = 184;
/** How long the reader stops typing before a comment is saved. */
const PAUSE_MS = 800;

export function SelectionBar({
  selected,
  onHighlight,
  onToNotes,
  onMakeCard,
  onExplain,
  onListen,
}: {
  selected: Selected;
  onHighlight: (colour: Colour, note: boolean) => void;
  onToNotes: () => void;
  onMakeCard: () => void;
  onExplain?: () => void;
  onListen?: () => void;
}) {
  return (
    <Floating
      at={selected}
      width={MENU}
      role="toolbar"
      aria-label="Highlight the selection"
      // Keeps the text selected while a button is pressed.
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="flex justify-between border-b border-line p-1">
        <Swatches onPick={(c) => onHighlight(c, false)} />
      </div>
      <div className="grid p-1">
        <Action
          icon={MessageSquareText}
          label="Comment"
          onClick={() => onHighlight("yellow", true)}
        />
        <Action icon={NotesWindow} label="To notes" onClick={onToNotes} />
        <Action icon={CardsWindow} label="Make a card" onClick={onMakeCard} />
        <CopyAction text={selected.quote} />
        {onExplain && <Action icon={Sparkles} label="Explain" onClick={onExplain} />}
        {onListen && <Action icon={Volume2} label="Listen" onClick={onListen} />}
      </div>
    </Floating>
  );
}

/** What to do with a part of a page just cut out, with the part still outlined. */
export function CutMenu({
  box,
  image,
  onAsk,
  onToNotes,
  onMakeCard,
  onDownload,
  onClose,
}: {
  box: Box;
  image: string;
  onAsk?: () => void;
  onToNotes: () => void;
  onMakeCard: () => void;
  onDownload: () => void;
  onClose: () => void;
}) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const win = card.current?.ownerDocument.defaultView ?? window;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onDown = (e: PointerEvent) => {
      if (!card.current?.contains(e.target as Node)) onClose();
    };
    win.addEventListener("keydown", onKey);
    win.addEventListener("pointerdown", onDown, true);
    win.addEventListener("wheel", onClose, { passive: true });
    return () => {
      win.removeEventListener("keydown", onKey);
      win.removeEventListener("pointerdown", onDown, true);
      win.removeEventListener("wheel", onClose);
    };
  }, [onClose]);
  return (
    <>
      <OnTop>
        <div
          aria-hidden
          className="pointer-events-none fixed z-40 rounded-xs border-2 border-accent bg-accent/10"
          style={{ left: box.x0, top: box.y0, width: box.x1 - box.x0, height: box.y1 - box.y0 }}
        />
      </OnTop>
      <Floating
        at={{ x: (box.x0 + box.x1) / 2, y: box.y1 }}
        above={box.y0}
        width={MENU}
        role="dialog"
        aria-label="The part you cut out"
      >
        <div ref={card} className="grid p-1">
          {onAsk && <Action icon={PaperChat} label="Ask in the chat" onClick={onAsk} />}
          <Action icon={NotesWindow} label="To notes" onClick={onToNotes} />
          <Action icon={CardsWindow} label="Make a card" onClick={onMakeCard} />
          <CopyAction image={image} />
          <Action icon={Download} label="Download" onClick={onDownload} />
        </div>
      </Floating>
    </>
  );
}

export function NoteCard({
  note,
  at,
  onSave,
  onColour,
  onDelete,
  onToNotes,
  onMakeCard,
  onClose,
}: {
  note: Annotation;
  at: Point;
  onSave: (comment: string) => void;
  onColour: (colour: Colour) => void;
  onDelete: () => void;
  onToNotes: () => void;
  onMakeCard: () => void;
  onClose: () => void;
}) {
  const [sent, setSent] = useState(false);
  const [text, setText] = useState(() => unsaved.get(note.id) ?? note.comment ?? "");
  const box = useRef<HTMLTextAreaElement>(null);
  const { id } = note;
  const save = useRef(() => {});

  useEffect(() => {
    save.current = () => {
      const typed = unsaved.get(id);
      if (typed !== undefined) onSave(typed);
    };
  });
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
    const keep = () => save.current();
    window.addEventListener("pagehide", keep);
    // Closing the card in any way keeps what was typed.
    return () => {
      window.removeEventListener("pagehide", keep);
      keep();
    };
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each change of the text starts the wait again
  useEffect(() => {
    const timer = window.setTimeout(() => save.current(), PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [text]);

  return (
    <Floating at={at} width={300} role="dialog" aria-label="Your comment" data-testid="note">
      <div className="flex items-center border-b border-line p-1">
        <Swatches value={note.color} onPick={onColour} />
        <span className="flex-1" />
        <IconButton
          icon={Trash2}
          label="Delete highlight"
          danger
          onClick={() => {
            unsaved.delete(id);
            onDelete();
          }}
        />
        <IconButton icon={X} label="Close comment" shortcut="Esc" onClick={onClose} />
      </div>
      {note.quote && (
        <div className="grid border-b border-line p-1">
          <Action
            icon={sent ? Check : NotesWindow}
            label={sent ? "Added to the notes" : "To notes"}
            onClick={() => {
              onToNotes();
              setSent(true);
            }}
          />
          <Action icon={CardsWindow} label="Make a card" onClick={onMakeCard} />
          <CopyAction text={note.quote} />
        </div>
      )}
      <textarea
        ref={box}
        className="block h-24 w-full resize-none bg-transparent p-3 text-ui text-ink outline-none placeholder:text-muted"
        placeholder="Write a comment"
        aria-label="Comment"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          unsaved.set(id, e.target.value);
        }}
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
        <p className="mt-1 fade-lines-8 text-ui leading-snug text-body">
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

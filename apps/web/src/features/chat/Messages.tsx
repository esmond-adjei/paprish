"use client";

import { ChevronRight, Highlighter, NotebookPen } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { Point } from "@/components/Floating";
import { MathText } from "@/components/MathText";
import { IconButton } from "@/components/ui/IconButton";
import { api, explain } from "@/lib/api";
import { useAsk } from "@/stores/ask";
import type { DocModel } from "@/types/docmodel";
import type { ChatCitation, ChatMessage } from "@/types/library";
import type { SourceSpan } from "@/types/papergraph";
import { BEYOND, blocksOf, noteText, type Piece, sourcesOf } from "./answer";
import { SourceCard } from "./SourceCard";

export function Question({ message }: { message: ChatMessage }) {
  return (
    <div className="mb-4 ml-auto w-fit max-w-[85%] border border-line bg-surface px-3 py-2">
      {message.context && (
        <p className="quote mb-1.5 line-clamp-3 border-l-2 border-line-strong pl-2 text-caption text-muted">
          {message.context}
        </p>
      )}
      <p className="text-reading whitespace-pre-wrap text-ink">{message.content}</p>
    </div>
  );
}

export function Answer({
  paperId,
  text,
  saved,
  model,
  thinking,
  live = false,
  doc,
  onOpenSource,
}: {
  paperId: string;
  text: string;
  saved?: ChatCitation[];
  model?: string | null;
  thinking?: string | null;
  live?: boolean;
  doc: DocModel | null;
  onOpenSource?: (spans: SourceSpan[]) => void;
}) {
  const [kept, setKept] = useState<string | null>(null);
  const sources = sourcesOf(text, saved, doc);
  const blocks = blocksOf(text, sources);
  const first = [...sources.values()][0];

  const open = (c: ChatCitation) =>
    onOpenSource?.([
      { quote: c.quote, page: c.page, sentence_ids: [c.sentence_id], bboxes: c.bboxes },
    ]);

  const sectionOf = (id: string) => doc?.sentences.find((s) => s.id === id)?.section ?? null;
  const piece = (p: Piece, i: number) =>
    typeof p === "string" ? (
      <MathText key={i} text={p} />
    ) : (
      <Cite
        key={i}
        cite={p.cite}
        source={p.source}
        section={sectionOf(p.source.sentence_id)}
        onOpen={onOpenSource ? () => open(p.source) : undefined}
      />
    );

  const keep = async () => {
    if (!first) return;
    try {
      const note = await api.annotate(paperId, {
        kind: "note",
        page: first.page,
        bboxes: first.bboxes ?? [],
        quote: first.quote,
        color: "blue",
        comment: noteText(text, sources),
      });
      useAsk.getState().keep([note]);
      setKept(`Kept as a note on page ${first.page}`);
    } catch (e) {
      setKept(explain(e));
    }
  };

  const [marked, setMarked] = useState(false);
  const cited = [...new Map([...sources.values()].map((c) => [c.sentence_id, c])).values()];
  const highlight = async () => {
    try {
      const have = await api.annotations(paperId);
      const fresh = cited.filter(
        (c) =>
          !have.some((a) => a.kind === "highlight" && a.page === c.page && a.quote === c.quote),
      );
      const made = await Promise.all(
        fresh.map((c) =>
          api.annotate(paperId, {
            kind: "highlight",
            page: c.page,
            bboxes: c.bboxes ?? [],
            quote: c.quote,
            color: "yellow",
          }),
        ),
      );
      useAsk.getState().keep(made);
      setMarked(true);
      const n = made.length;
      setKept(
        n === 0
          ? "Every cited sentence was already highlighted"
          : `Highlighted ${n} ${n === 1 ? "sentence" : "sentences"}`,
      );
    } catch (e) {
      setKept(explain(e));
    }
  };

  return (
    <div className="group/answer mb-5 text-reading leading-relaxed text-body" data-testid="answer">
      {thinking && <Thinking text={thinking} live={live && !text} />}
      {blocks.map((b, bi) => {
        const key = `${bi}-${b.items.length}`;
        const items = b.items.map((it, ii) => it.map((p, pi) => piece(p, ii * 1000 + pi)));
        if (b.list)
          return (
            <ul key={key} className="mb-3 list-disc pl-5">
              {items.map((it, ii) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: list items have no identity beyond their order
                <li key={ii}>{it}</li>
              ))}
            </ul>
          );
        if (b.beyond)
          return (
            <p
              key={key}
              className="mb-3 border-l-2 border-dashed border-line-strong pl-3 text-ui text-muted"
            >
              <span className="text-ink">{BEYOND}</span>
              {(b.items[0] ?? []).map((p, pi) =>
                piece(typeof p === "string" ? p.replace(BEYOND, "") : p, pi),
              )}
            </p>
          );
        return (
          <p key={key} className="mb-3">
            {items[0]}
          </p>
        );
      })}
      {saved !== undefined && (
        <div className="flex min-h-control-sm items-center gap-2 text-caption text-muted">
          {kept && <span role="status">{kept}</span>}
          {saved.length === 0 && <span>No sentence of the paper cited.</span>}
          {/* Actions stay out of the way until the answer is pointed at or focused. */}
          <div className="flex min-w-0 flex-1 items-center gap-2 opacity-0 transition-opacity duration-150 group-focus-within/answer:opacity-100 group-hover/answer:opacity-100">
            {first && !kept && (
              <IconButton
                icon={NotebookPen}
                size="sm"
                label="Keep as note"
                className="-ml-1"
                onClick={keep}
              />
            )}
            {cited.length > 0 && !marked && (
              <IconButton
                icon={Highlighter}
                size="sm"
                label={
                  cited.length === 1
                    ? "Highlight the cited sentence"
                    : `Highlight the ${cited.length} cited sentences`
                }
                className={first && !kept ? "" : "-ml-1"}
                onClick={highlight}
              />
            )}
            {model && <span className="ml-auto truncate">{model}</span>}
          </div>
        </div>
      )}
    </div>
  );
}

const SHOW_MS = 120;
const HIDE_MS = 160;

/** A citation number; hovering or focusing it shows the sentence, clicking opens it in the PDF. */
export function Cite({
  cite,
  source,
  section,
  onOpen,
}: {
  cite: number;
  source: ChatCitation;
  section: string | null;
  onOpen?: () => void;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [at, setAt] = useState<Point | null>(null);

  const later = (fn: () => void, ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(fn, ms);
  };
  const show = () => {
    const r = button.current?.getBoundingClientRect();
    if (r) setAt({ x: r.left + r.width / 2, y: r.bottom - 6 });
  };
  const hide = () => setAt(null);

  useEffect(() => {
    if (!at) return;
    // The card is fixed to the window, so it would drift from its number as the chat scrolls.
    const away = () => setAt(null);
    window.addEventListener("scroll", away, true);
    return () => window.removeEventListener("scroll", away, true);
  }, [at]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={`Source ${cite}, page ${source.page}`}
        aria-describedby={at ? id : undefined}
        aria-disabled={!onOpen}
        className="mx-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center border border-accent px-1 align-[2px] font-sans text-[11px] leading-none text-accent hover:bg-accent-pale aria-disabled:cursor-default"
        onClick={() => onOpen?.()}
        onPointerEnter={() => later(show, SHOW_MS)}
        onPointerLeave={() => later(hide, HIDE_MS)}
        onFocus={show}
        onBlur={() => later(hide, HIDE_MS)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && at) {
            e.stopPropagation();
            hide();
          }
        }}
      >
        {cite}
      </button>
      {at && (
        <SourceCard
          id={id}
          cite={cite}
          quote={source.quote}
          page={source.page}
          section={section}
          at={at}
          onEnter={() => timer.current && clearTimeout(timer.current)}
          onLeave={() => later(hide, HIDE_MS)}
        />
      )}
    </>
  );
}

/** The model's reasoning: open and following along while it thinks, folded away once it answers. */
export function Thinking({ text, live }: { text: string; live: boolean }) {
  const [open, setOpen] = useState(live);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!live) setOpen(false);
  }, [live]);
  useEffect(() => {
    const el = body.current;
    if (live && el && text) el.scrollTop = el.scrollHeight;
  }, [live, text]);
  return (
    <div className="mb-3" data-testid="thinking">
      <button
        type="button"
        aria-expanded={open}
        className="-ml-1 flex h-control-sm items-center gap-1 px-1 text-caption text-muted hover:text-ink"
        onClick={() => setOpen((o) => !o)}
      >
        <ChevronRight
          className={`size-3.5 transition-transform ${open ? "rotate-90" : ""}`}
          strokeWidth={2}
        />
        <span className={live ? "animate-pulse" : undefined}>
          {live ? "Thinking" : "Thought before answering"}
        </span>
      </button>
      {open && (
        <div
          ref={body}
          data-presence="open"
          className="mt-1 max-h-60 overflow-y-auto border-l-2 border-line pl-3 text-caption leading-relaxed whitespace-pre-wrap text-muted"
        >
          <MathText text={text.trim()} />
        </div>
      )}
    </div>
  );
}

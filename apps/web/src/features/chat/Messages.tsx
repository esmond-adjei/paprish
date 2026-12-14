"use client";

import { ChevronRight, Highlighter, NotebookPen, Pencil, RotateCcw, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Cite } from "@/components/Cite";
import { CopyButton } from "@/components/CopyButton";
import { MathText } from "@/components/MathText";
import { answerLogo, ProviderLogo, shortModel } from "@/components/ProviderLogo";
import { IconButton } from "@/components/ui/IconButton";
import { Dots } from "@/components/ui/Loading";
import { Stop } from "@/components/ui/Stop";
import { api, explain } from "@/lib/api";
import { useAsk } from "@/stores/ask";
import { useVoice } from "@/stores/voice";
import type { DocModel } from "@/types/docmodel";
import type { ChatCitation, ChatMessage } from "@/types/library";
import type { SourceSpan } from "@/types/papergraph";
import { BEYOND, blocksOf, noteText, type Piece, sourcesOf } from "./answer";

export function Question({
  message,
  image,
  onEdit,
}: {
  message: ChatMessage;
  image?: string;
  /** Asks the edited question in its place, dropping what came after. Absent while answering. */
  onEdit?: (text: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const save = (text: string) => {
    setEditing(false);
    const next = text.trim();
    if (next && next !== message.content) onEdit?.(next);
  };
  return (
    <div className="group/question mb-4 ml-auto flex w-fit max-w-[85%] flex-col items-end">
      <div
        className={`rounded-md border bg-surface px-3 py-2 ${editing ? "w-full min-w-64 border-accent" : "border-line"}`}
      >
        {image ? (
          // biome-ignore lint/performance/noImgElement: a data URL cut in the browser, which next/image cannot optimise
          <img
            src={image}
            alt={message.context ?? "The part of the paper asked about"}
            className="mb-2 max-h-48 max-w-full rounded-xs border border-edge bg-white object-contain"
          />
        ) : (
          message.context && (
            <p className="quote mb-1.5 fade-lines-3 border-l-2 border-line-strong pl-2 text-caption text-muted">
              {message.context}
            </p>
          )
        )}
        {editing ? (
          <textarea
            ref={(el) => el?.focus()}
            defaultValue={message.content}
            aria-label="Edit your question"
            className="field-sizing-content block max-h-[40vh] min-h-control w-full resize-none bg-transparent text-reading text-ink outline-none"
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                setEditing(false);
              } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                save(e.currentTarget.value);
              }
            }}
            onBlur={() => setEditing(false)}
          />
        ) : (
          <p className="text-reading whitespace-pre-wrap text-ink">{message.content}</p>
        )}
      </div>
      {!editing && (
        <div className="mt-0.5 flex gap-0.5 opacity-0 transition-opacity duration-150 group-focus-within/question:opacity-100 group-hover/question:opacity-100">
          <CopyButton label="Copy question" text={() => message.content} />
          {onEdit && (
            <IconButton
              icon={Pencil}
              size="sm"
              label="Edit question"
              onClick={() => setEditing(true)}
            />
          )}
        </div>
      )}
    </div>
  );
}

/** How many copies of each saved answer are on screen, so reading stops when none is. */
const shown = new Map<string, number>();

export function Answer({
  id,
  paperId,
  text,
  saved,
  model,
  thinking,
  live = false,
  doc,
  onOpenSource,
  listen = false,
  onRetry,
}: {
  /** The saved message's id; a live answer has none. */
  id?: string;
  paperId: string;
  text: string;
  saved?: ChatCitation[];
  model?: string | null;
  thinking?: string | null;
  live?: boolean;
  doc: DocModel | null;
  onOpenSource?: (spans: SourceSpan[]) => void;
  /** Offer to read it aloud. */
  listen?: boolean;
  /** Asks its question again for a fresh answer; only the latest answer offers it. */
  onRetry?: () => void;
}) {
  const [kept, setKept] = useState<string | null>(null);
  const reading = useVoice((s) => id !== undefined && s.reading === id);
  useEffect(() => {
    if (id === undefined) return;
    shown.set(id, (shown.get(id) ?? 0) + 1);
    return () => {
      shown.set(id, (shown.get(id) ?? 1) - 1);
      // Checked later, as a remount (StrictMode, a moved panel) shows the answer again at once.
      setTimeout(() => {
        const voice = useVoice.getState();
        if (!shown.get(id) && voice.reading === id) voice.stop();
      });
    };
  }, [id]);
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
    <div className="group/answer mb-5 text-reading leading-relaxed text-ink" data-testid="answer">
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
          <div
            className={`flex min-w-0 flex-1 items-center gap-2 ${reading ? "" : "opacity-0"} transition-opacity duration-150 group-focus-within/answer:opacity-100 group-hover/answer:opacity-100`}
          >
            {listen && id && (
              <IconButton
                icon={reading ? Stop : Volume2}
                size="sm"
                className="-ml-1"
                label={reading ? "Stop reading aloud" : "Listen"}
                pressed={reading}
                onClick={() =>
                  reading ? useVoice.getState().stop() : useVoice.getState().read(id, text, paperId)
                }
              />
            )}
            <CopyButton
              label="Copy answer"
              className={listen && id ? "" : "-ml-1"}
              text={() => noteText(text, sources)}
            />
            {onRetry && (
              <IconButton icon={RotateCcw} size="sm" label="Answer again" onClick={onRetry} />
            )}
            {first && !kept && (
              <IconButton icon={NotebookPen} size="sm" label="Keep as note" onClick={keep} />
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
                onClick={highlight}
              />
            )}
            {model && (
              <span className="ml-auto flex min-w-0 items-center gap-1.5">
                <ProviderLogo id={answerLogo(model)} name={model} />
                <span className="fade-end" title={model}>
                  {shortModel(model)}
                </span>
              </span>
            )}
          </div>
        </div>
      )}
    </div>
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
        {live ? (
          <span className="flex items-center gap-2">
            <Dots />
            <span className="shimmer">Thinking</span>
          </span>
        ) : (
          "Thought before answering"
        )}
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

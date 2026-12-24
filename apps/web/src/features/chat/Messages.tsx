"use client";

import {
  GitBranchPlus,
  Highlighter,
  Network,
  NotebookPen,
  Pencil,
  RotateCcw,
  Volume2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Cite } from "@/components/Cite";
import { CopyButton } from "@/components/CopyButton";
import { Markdown } from "@/components/Markdown";
import { answerLogo, ProviderLogo, shortModel } from "@/components/ProviderLogo";
import { Thinking } from "@/components/Thinking";
import { IconButton } from "@/components/ui/IconButton";
import { Stop } from "@/components/ui/Stop";
import { api, explain } from "@/lib/api";
import { cleanSection } from "@/lib/describe";
import { useAsk } from "@/stores/ask";
import { useNoteInbox } from "@/stores/noteInbox";
import { useVoice } from "@/stores/voice";
import type { DocModel } from "@/types/docmodel";
import type { ChatCitation, ChatFigure, ChatMessage } from "@/types/library";
import type { SourceSpan } from "@/types/papergraph";
import { BEYOND, figuresOf, keptMarkdown, noteText, prepare, sourcesOf } from "./answer";
import { Made } from "./Made";

const MAP_MODEL = "paprish:map";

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
    const next = text.trim();
    const changed = next && next !== message.content;
    // Kept open while an answer is being written, as it can't be asked yet.
    if (changed && !onEdit) return;
    setEditing(false);
    if (changed) onEdit?.(next);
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
            onBlur={(e) => {
              if (e.currentTarget.value === message.content) setEditing(false);
            }}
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

/** A figure an answer points to, shown inline; clicking it opens the page. */
function FigureShot({
  src,
  figure,
  onOpen,
}: {
  src: string;
  figure: ChatFigure;
  onOpen?: () => void;
}) {
  const picture = (
    // biome-ignore lint/performance/noImgElement: drawn by the API, which next/image cannot reach
    <img
      src={src}
      alt={`${figure.label} from the paper`}
      loading="lazy"
      className="max-h-80 w-full rounded-sm border border-line bg-white object-contain p-2 group-hover:border-line-strong"
    />
  );
  return (
    <span className="my-2 block">
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          aria-label={`Open ${figure.label} in the PDF`}
          className="group block cursor-pointer overflow-hidden rounded-sm text-left"
        >
          {picture}
        </button>
      ) : (
        picture
      )}
    </span>
  );
}

export function Answer({
  id,
  paperId,
  text,
  saved,
  savedFigures,
  model,
  thinking,
  live = false,
  doc,
  onOpenSource,
  listen = false,
  latest = false,
  onToggleMap,
  onMap = false,
  onRetry,
  cards = [],
}: {
  /** The saved message's id; a live answer has none. */
  id?: string;
  paperId: string;
  text: string;
  saved?: ChatCitation[];
  savedFigures?: ChatFigure[];
  model?: string | null;
  thinking?: string | null;
  live?: boolean;
  doc: DocModel | null;
  onOpenSource?: (spans: SourceSpan[]) => void;
  /** Offer to read it aloud. */
  listen?: boolean;
  /** The conversation's last answer keeps its actions in view. */
  latest?: boolean;
  /** Puts the answer on the map as a topic of its own, or takes it off again. */
  onToggleMap?: () => void;
  onMap?: boolean;
  /** Asks its question again for a fresh answer; only the latest answer offers it. */
  onRetry?: () => void;
  /** Questions written because the reader asked for some. */
  cards?: string[];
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
  const figures = figuresOf(text, savedFigures, doc);
  const md = prepare(text, sources, figures);

  const open = (c: ChatCitation) =>
    onOpenSource?.([
      { quote: c.quote, page: c.page, sentence_ids: [c.sentence_id], bboxes: c.bboxes },
    ]);

  const figure = (id: string) => {
    const f = figures.get(id.toLowerCase());
    if (!f) return null;
    const at = f.bboxes ?? [];
    return (
      <FigureShot
        src={api.figureUrl(paperId, f.id)}
        figure={f}
        onOpen={
          onOpenSource
            ? () =>
                onOpenSource([
                  {
                    quote: f.caption ?? f.label,
                    page: f.page,
                    sentence_ids: [],
                    bboxes: at,
                    figure_ref: f.label,
                  },
                ])
            : undefined
        }
      />
    );
  };

  const sectionOf = (id: string) => {
    const section = doc?.sentences.find((s) => s.id === id)?.section;
    return section ? cleanSection(section) : null;
  };
  const cite = (id: string, n: number) => {
    const source = sources.get(id);
    if (!source) return null;
    return (
      <Cite
        cite={n}
        source={source}
        section={sectionOf(id)}
        onOpen={onOpenSource ? () => open(source) : undefined}
      />
    );
  };

  const [marked, setMarked] = useState(false);
  const cited = [...new Map([...sources.values()].map((c) => [c.sentence_id, c])).values()];
  const keep = () => {
    useNoteInbox.getState().send(
      paperId,
      { markdown: keptMarkdown(text, sources, figures), fromModel: true },
      ...cited.map((c) => ({
        quote: {
          annotationId: null,
          quote: c.quote,
          page: c.page,
          color: "blue" as const,
          boxes: c.bboxes ?? [],
        },
      })),
    );
    setKept("Kept in your notes");
  };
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
      {md.main.trim() && <Markdown text={md.main} cite={cite} figure={figure} />}
      {md.beyond !== null && (
        <div className="mb-3 border-l-2 border-dashed border-line-strong pl-3 text-ui text-muted">
          <Markdown text={`**${BEYOND}** ${md.beyond}`} cite={cite} />
        </div>
      )}
      {md.after.trim() && <Markdown text={md.after} cite={cite} figure={figure} />}
      {cards.length > 0 && <Made paperId={paperId} ids={cards} />}
      {saved !== undefined && (
        <div className="flex min-h-control-sm items-center gap-2 text-caption text-muted">
          {kept && <span role="status">{kept}</span>}
          {/* Actions stay out of the way until the answer is pointed at or focused. */}
          <div
            className={`flex min-w-0 flex-1 items-center gap-2 ${reading || latest ? "" : "opacity-0"} transition-opacity duration-150 group-focus-within/answer:opacity-100 group-hover/answer:opacity-100`}
          >
            {listen && id && !cards.length && (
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
            {!cards.length && (
              <CopyButton
                label="Copy answer"
                className={listen && id ? "" : "-ml-1"}
                text={() => noteText(text, sources, figures)}
              />
            )}
            {onRetry && (
              <IconButton icon={RotateCcw} size="sm" label="Answer again" onClick={onRetry} />
            )}
            {!kept && !cards.length && (
              <IconButton icon={NotebookPen} size="sm" label="Keep in my notes" onClick={keep} />
            )}
            {onToggleMap && !cards.length && (
              <IconButton
                icon={GitBranchPlus}
                size="sm"
                label={onMap ? "Take it off the map" : "Add to the map"}
                pressed={onMap}
                onClick={onToggleMap}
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
                onClick={highlight}
              />
            )}
            {model === MAP_MODEL ? (
              <span
                className="ml-auto flex min-w-0 items-center gap-1.5"
                title="Read from the map's numbers; no model was asked"
              >
                <Network className="size-4 text-success" aria-hidden />
                <span className="fade-end">From the map</span>
              </span>
            ) : (
              model && (
                <span className="ml-auto flex min-w-0 items-center gap-1.5">
                  <ProviderLogo id={answerLogo(model)} name={model} />
                  <span className="fade-end" title={model}>
                    {shortModel(model)}
                  </span>
                </span>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}

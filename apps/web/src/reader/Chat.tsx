"use client";

import { ArrowUp, ChevronRight, NotebookPen, Square, Trash2, X } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { api, explain } from "@/lib/api";
import type { DocModel } from "@/types/docmodel";
import type { ChatCitation, ChatMessage } from "@/types/library";
import type { SourceSpan } from "@/types/papergraph";
import { MathText } from "@/ui/MathText";
import { BEYOND, blocksOf, noteText, type Piece, sourcesOf } from "./answer";
import { type Point, SourceCard } from "./Cards";
import { type ChatContext, useChat } from "./chatStore";
import { PanelEmpty } from "./Dock";

const SUGGESTIONS = [
  "What is the main finding?",
  "Explain the method in plain words.",
  "What are the limitations?",
];

const small =
  "flex h-7 items-center gap-1.5 px-2 text-[13px] text-muted hover:bg-hover hover:text-ink";

export function ChatPanel({
  paperId,
  doc,
  onOpenSource,
}: {
  paperId: string;
  doc: DocModel | null;
  onOpenSource?: (spans: SourceSpan[]) => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [writing, setWriting] = useState<string | null>(null);
  const [thinking, setThinking] = useState("");
  const [draft, setDraft] = useState("");
  const [context, setContext] = useState<ChatContext | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const stop = useRef<AbortController | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const pendingTick = useChat((s) => s.pending?.tick);
  const busy = writing !== null;

  useEffect(() => {
    let alive = true;
    api
      .chat(paperId)
      .then((list) => alive && setMessages(list))
      .catch((e) => alive && setProblem(explain(e)));
    return () => {
      alive = false;
      stop.current?.abort();
    };
  }, [paperId]);

  useEffect(() => {
    const el = log.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 160)
      el.scrollTop = el.scrollHeight;
  });

  const send = useCallback(
    async (question: string, about: ChatContext | null) => {
      const text = question.trim();
      if (!text || stop.current) return;
      const controller = new AbortController();
      stop.current = controller;
      setProblem(null);
      setWriting("");
      setThinking("");
      setDraft("");
      setContext(null);
      let asked: string | null = null;
      try {
        await api.ask(
          paperId,
          { question: text, context_kind: about?.kind ?? null, context: about?.text ?? null },
          (e) => {
            if (e.kind === "question" && e.message) {
              const m = e.message;
              asked = m.id;
              setMessages((list) => [...(list ?? []), m]);
            } else if (e.kind === "thinking") {
              setThinking((t) => t + (e.text ?? ""));
            } else if (e.kind === "text") {
              setWriting((w) => (w ?? "") + (e.text ?? ""));
            } else if (e.kind === "answer" && e.message) {
              const m = e.message;
              setMessages((list) => [...(list ?? []), m]);
              setWriting(null);
            } else if (e.kind === "error") {
              setProblem(e.text || "The model could not answer.");
              setMessages((list) => (list ?? []).filter((m) => m.id !== asked));
              setDraft(text);
              setContext(about);
            }
          },
          controller.signal,
        );
      } catch (e) {
        if (controller.signal.aborted) {
          // The server keeps what was written; fetch it once it is saved.
          window.setTimeout(() => {
            api.chat(paperId).then(setMessages, () => {});
          }, 400);
        } else {
          setProblem(explain(e));
          setDraft(text);
          setContext(about);
        }
      } finally {
        stop.current = null;
        setWriting(null);
      }
    },
    [paperId],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on each new request from the PDF or the map
  useEffect(() => {
    if (pendingTick === undefined || !doc) return;
    const p = useChat.getState().take();
    if (!p) return;
    if (p.ask && !stop.current) {
      void send(p.ask, p.context);
    } else {
      setContext(p.context);
      input.current?.focus();
    }
  }, [pendingTick, doc]);

  if (!doc) return <PanelEmpty>You can ask about the paper once it has been read.</PanelEmpty>;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void send(draft, context);
  };

  return (
    <section aria-label="Ask about the paper" className="flex size-full flex-col bg-page">
      <div className="flex items-center gap-2 border-b border-line py-1 pr-1 pl-4">
        <p className="min-w-0 flex-1 truncate text-[13px] text-muted">
          Answers cite the paper. Click a number to see the sentence.
        </p>
        {Boolean(messages?.length) &&
          (clearing ? (
            <>
              <button
                type="button"
                className={small}
                onClick={async () => {
                  setClearing(false);
                  try {
                    await api.clearChat(paperId);
                    setMessages([]);
                  } catch (e) {
                    setProblem(explain(e));
                  }
                }}
              >
                Clear all
              </button>
              <button type="button" className={small} onClick={() => setClearing(false)}>
                Keep
              </button>
            </>
          ) : (
            <button
              type="button"
              className={small}
              disabled={busy}
              onClick={() => setClearing(true)}
            >
              <Trash2 className="size-4" strokeWidth={1.75} /> Clear
            </button>
          ))}
      </div>

      <div
        ref={log}
        role="log"
        aria-label="Conversation"
        className="flex-1 overflow-y-auto px-4 py-4"
      >
        {messages?.length === 0 && !busy && (
          <div className="text-[14px] text-muted">
            <p>
              Ask anything about this paper: what a term means, how a result was measured, or what a
              passage says in plain words. Select text in the PDF and choose Explain to ask about
              it.
            </p>
            <div className="mt-4 flex flex-col items-start gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  className="border border-line px-3 py-1.5 text-left text-[14px] text-body hover:bg-hover hover:text-ink"
                  onClick={() => void send(s, null)}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages?.map((m) =>
          m.role === "user" ? (
            <Question key={m.id} message={m} />
          ) : (
            <Answer
              key={m.id}
              paperId={paperId}
              text={m.content}
              saved={m.citations ?? []}
              model={m.model ?? null}
              thinking={m.thinking ?? null}
              doc={doc}
              onOpenSource={onOpenSource}
            />
          ),
        )}
        {writing !== null &&
          (writing || thinking ? (
            <Answer
              paperId={paperId}
              text={writing}
              thinking={thinking}
              live
              doc={doc}
              onOpenSource={onOpenSource}
            />
          ) : (
            <p className="mb-5 text-[14px] text-muted" aria-live="polite">
              Reading the paper
            </p>
          ))}
      </div>

      <form onSubmit={submit} className="border-t border-line p-3">
        {problem && (
          <p role="alert" className="mb-2 text-[13px] text-ink">
            {problem}
          </p>
        )}
        {context && (
          <div className="mb-2 flex items-start gap-2 border-l-2 border-accent bg-surface py-1.5 pr-1 pl-2.5">
            <p className="line-clamp-2 min-w-0 flex-1 text-[13px] text-body">
              <span className="text-muted">
                {context.kind === "topic" ? "About the topic: " : "About: "}
              </span>
              {context.label}
            </p>
            <button
              type="button"
              aria-label="Do not ask about this"
              className="flex size-6 shrink-0 items-center justify-center text-icon hover:bg-hover hover:text-ink"
              onClick={() => setContext(null)}
            >
              <X className="size-4" strokeWidth={1.75} />
            </button>
          </div>
        )}
        <div className="flex items-end gap-2 border border-line-strong bg-surface focus-within:border-accent">
          <textarea
            ref={input}
            value={draft}
            rows={2}
            aria-label="Your question"
            placeholder={context ? "What would you like to know about it?" : "Ask about the paper"}
            className="max-h-40 min-h-12 flex-1 resize-none bg-transparent px-3 py-2 text-[15px] text-ink outline-none placeholder:text-muted"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
            }}
          />
          {busy ? (
            <button
              type="button"
              aria-label="Stop the answer"
              title="Stop"
              className="m-1.5 flex size-8 items-center justify-center bg-ink text-page"
              onClick={() => stop.current?.abort()}
            >
              <Square className="size-3.5" fill="currentColor" />
            </button>
          ) : (
            <button
              type="submit"
              aria-label="Ask"
              title="Ask (Enter)"
              disabled={!draft.trim()}
              className="m-1.5 flex size-8 items-center justify-center bg-accent text-white disabled:bg-hover disabled:text-muted"
            >
              <ArrowUp className="size-4" strokeWidth={2} />
            </button>
          )}
        </div>
      </form>
    </section>
  );
}

function Question({ message }: { message: ChatMessage }) {
  return (
    <div className="mb-4 ml-auto w-fit max-w-[85%] border border-line bg-surface px-3 py-2">
      {message.context && (
        <p className="quote mb-1.5 line-clamp-3 border-l-2 border-line-strong pl-2 text-[13px] text-muted">
          {message.context}
        </p>
      )}
      <p className="text-[15px] whitespace-pre-wrap text-ink">{message.content}</p>
    </div>
  );
}

function Answer({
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
      useChat.getState().keep(note);
      setKept(`Kept as a note on page ${first.page}`);
    } catch (e) {
      setKept(explain(e));
    }
  };

  return (
    <div className="mb-5 text-[15px] leading-relaxed text-body" data-testid="answer">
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
              className="mb-3 border-l-2 border-dashed border-line-strong pl-3 text-[14px] text-muted"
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
        <div className="flex items-center gap-2 text-[13px] text-muted">
          {first && !kept && (
            <button type="button" className={`${small} -ml-2`} onClick={keep}>
              <NotebookPen className="size-4" strokeWidth={1.75} /> Keep as note
            </button>
          )}
          {kept && <span role="status">{kept}</span>}
          {saved.length === 0 && <span>No sentence of the paper cited.</span>}
          {model && <span className="ml-auto truncate">{model}</span>}
        </div>
      )}
    </div>
  );
}

const SHOW_MS = 120;
const HIDE_MS = 160;

/** A citation number; hovering or focusing it shows the sentence, clicking opens it in the PDF. */
function Cite({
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
          canOpen={Boolean(onOpen)}
          onEnter={() => timer.current && clearTimeout(timer.current)}
          onLeave={() => later(hide, HIDE_MS)}
        />
      )}
    </>
  );
}

/** The model's reasoning: open and following along while it thinks, folded away once it answers. */
function Thinking({ text, live }: { text: string; live: boolean }) {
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
        className="-ml-1 flex items-center gap-1 px-1 text-[13px] text-muted hover:text-ink"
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
          className="mt-1 max-h-60 overflow-y-auto border-l-2 border-line pl-3 text-[13px] leading-relaxed whitespace-pre-wrap text-muted"
        >
          <MathText text={text.trim()} />
        </div>
      )}
    </div>
  );
}

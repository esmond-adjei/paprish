"use client";

import { ArrowUp, Square, Trash2, X } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { PanelEmpty } from "@/components/PanelEmpty";
import { api, explain } from "@/lib/api";
import { type ChatContext, useAsk } from "@/stores/ask";
import type { DocModel } from "@/types/docmodel";
import type { ChatMessage } from "@/types/library";
import type { SourceSpan } from "@/types/papergraph";
import { Answer, Question, small } from "./Messages";

const SUGGESTIONS = [
  "What is the main finding?",
  "Explain the method in plain words.",
  "What are the limitations?",
];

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
  const pendingTick = useAsk((s) => s.pending?.tick);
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
    const p = useAsk.getState().take();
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

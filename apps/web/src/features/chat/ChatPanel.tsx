"use client";

import { ArrowUp, Square, Trash2, X } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { PanelEmpty } from "@/components/PanelEmpty";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { api, explain } from "@/lib/api";
import { type ChatContext, useAsk } from "@/stores/ask";
import type { DocModel } from "@/types/docmodel";
import type { ChatMessage } from "@/types/library";
import type { SourceSpan } from "@/types/papergraph";
import { Answer, Question } from "./Messages";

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
      <div className="flex h-control-lg shrink-0 items-center gap-1 border-b border-line pr-1 pl-gutter">
        <h2 className="min-w-0 flex-1 truncate text-caption font-medium text-muted">Ask</h2>
        {Boolean(messages?.length) &&
          (clearing ? (
            <>
              <Button
                variant="danger"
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
              </Button>
              <Button variant="ghost" onClick={() => setClearing(false)}>
                Keep
              </Button>
            </>
          ) : (
            <IconButton
              icon={Trash2}
              label="Clear the conversation"
              disabled={busy}
              onClick={() => setClearing(true)}
            />
          ))}
      </div>

      <div
        ref={log}
        role="log"
        aria-label="Conversation"
        className="flex-1 overflow-y-auto px-4 py-4"
      >
        {messages?.length === 0 && !busy && (
          <div className="flex flex-col items-start gap-2">
            {SUGGESTIONS.map((s) => (
              <Button
                key={s}
                className="h-auto min-h-control py-1.5 text-left whitespace-normal"
                onClick={() => void send(s, null)}
              >
                {s}
              </Button>
            ))}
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
            <p className="mb-5 text-ui text-muted" aria-live="polite">
              Reading the paper
            </p>
          ))}
      </div>

      <form onSubmit={submit} className="border-t border-line p-3">
        {problem && (
          <p role="alert" className="mb-2 text-caption text-ink">
            {problem}
          </p>
        )}
        {context && (
          <div className="mb-2 flex items-start gap-2 border-l-2 border-accent bg-surface py-1.5 pr-1 pl-2.5">
            <p className="line-clamp-2 min-w-0 flex-1 text-caption text-body">
              <span className="text-muted">
                {context.kind === "topic" ? "About the topic: " : "About: "}
              </span>
              {context.label}
            </p>
            <IconButton
              icon={X}
              size="sm"
              label="Do not ask about this"
              onClick={() => setContext(null)}
            />
          </div>
        )}
        <div className="flex items-end gap-2 border border-edge bg-surface focus-within:border-accent">
          <textarea
            ref={input}
            value={draft}
            rows={2}
            aria-label="Your question"
            placeholder={context ? "What would you like to know about it?" : "Ask about the paper"}
            className="max-h-40 min-h-12 flex-1 resize-none bg-transparent px-3 py-2 text-reading text-ink outline-none placeholder:text-muted"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
            }}
          />
          {busy ? (
            <IconButton
              icon={Square}
              label="Stop the answer"
              className="m-1.5"
              onClick={() => stop.current?.abort()}
            />
          ) : (
            <IconButton
              icon={ArrowUp}
              type="submit"
              label="Ask"
              shortcut="Enter"
              disabled={!draft.trim()}
              className="m-1.5 bg-accent! text-on-accent! hover:bg-accent-hover!"
            />
          )}
        </div>
      </form>
    </section>
  );
}

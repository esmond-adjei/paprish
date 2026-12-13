"use client";

import { ArrowUp, Square, X } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Cite } from "@/components/Cite";
import { CopyButton } from "@/components/CopyButton";
import { MathText } from "@/components/MathText";
import { ModelPicker } from "@/components/ModelPicker";
import { IconButton } from "@/components/ui/IconButton";
import { Dots, Working } from "@/components/ui/Loading";
import { api, explain } from "@/lib/api";
import type { LibraryAnswer, LibraryCitation } from "@/types/library";

const RAW_MARKER = /\s*\[\d+:s\d{4}\]/g;
const MARKER = /\s*\[([0-9a-z_-]+):(s\d{4})\]/g;

/** Splits a checked answer into text and numbered citations, numbered by first mention. */
function pieces(answer: LibraryAnswer): (string | { n: number; c: LibraryCitation })[] {
  const byKey = new Map((answer.citations ?? []).map((c) => [`${c.paper_id}:${c.sentence_id}`, c]));
  const numbers = new Map<string, number>();
  const out: (string | { n: number; c: LibraryCitation })[] = [];
  let at = 0;
  for (const m of answer.content.matchAll(MARKER)) {
    out.push(answer.content.slice(at, m.index));
    at = (m.index ?? 0) + m[0].length;
    const key = `${m[1]}:${m[2]}`;
    const c = byKey.get(key);
    if (!c) continue;
    if (!numbers.has(key)) numbers.set(key, numbers.size + 1);
    out.push({ n: numbers.get(key) ?? 0, c });
  }
  out.push(answer.content.slice(at));
  return out;
}

/** The answer as plain text: numbered citations, then the sentences they point to. */
function plain(answer: LibraryAnswer): string {
  const cited = new Map<number, LibraryCitation>();
  const body = pieces(answer)
    .map((p) => {
      if (typeof p === "string") return p;
      cited.set(p.n, p.c);
      return ` [${p.n}]`;
    })
    .join("")
    .trim();
  if (!cited.size) return body;
  const sources = [...cited].map(([n, c]) => `[${n}] ${c.title}, p. ${c.page}`);
  return `${body}\n\nSources\n${sources.join("\n")}`;
}

export function AskLibrary({
  onClose,
  onOpen,
}: {
  onClose: () => void;
  onOpen: (c: LibraryCitation) => void;
}) {
  const [draft, setDraft] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  const [written, setWritten] = useState("");
  const [answer, setAnswer] = useState<LibraryAnswer | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const stop = useRef<AbortController | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    input.current?.focus();
    return () => stop.current?.abort();
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const question = draft.trim();
    if (!question || busy) return;
    stop.current = new AbortController();
    setAsked(question);
    setDraft("");
    setWritten("");
    setAnswer(null);
    setProblem(null);
    setBusy(true);
    try {
      await api.askLibrary(
        question,
        (ev) => {
          if (ev.kind === "text") setWritten((w) => w + ev.text);
          else if (ev.kind === "answer" && ev.answer) setAnswer(ev.answer);
          else if (ev.kind === "error") setProblem(ev.text ?? "Something went wrong.");
        },
        stop.current.signal,
      );
    } catch (err) {
      if (!stop.current.signal.aborted) setProblem(explain(err));
    } finally {
      setBusy(false);
    }
  };

  const papers = answer
    ? [...new Map((answer.citations ?? []).map((c) => [c.paper_id, c])).values()]
    : [];

  return (
    <section aria-label="Ask the library" className="flex h-full min-h-0 flex-col bg-page">
      <div className="flex h-control-lg shrink-0 items-center border-b border-line pr-1 pl-gutter">
        <h2 className="flex-1 text-caption text-muted">Ask the library</h2>
        <IconButton icon={X} label="Close" onClick={onClose} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-gutter py-4" aria-live="polite">
        {!asked && (
          <p className="text-ui text-muted">
            Ask about anything across your papers. The answer comes from the passages that best
            match your words, and cites the sentences it rests on.
          </p>
        )}
        {asked && (
          <p className="mb-4 ml-auto w-fit max-w-[85%] border border-line bg-surface px-3 py-2 text-reading whitespace-pre-wrap text-ink">
            {asked}
          </p>
        )}
        {busy && !written && <Working label="Searching the library" />}
        {problem && (
          <p role="alert" className="text-ui text-ink">
            {problem}
          </p>
        )}
        <div
          className="text-reading leading-relaxed whitespace-pre-wrap text-body"
          data-testid="library-answer"
        >
          {answer
            ? pieces(answer).map((p, i) =>
                typeof p === "string" ? (
                  // biome-ignore lint/suspicious/noArrayIndexKey: pieces have no identity beyond their order
                  <MathText key={i} text={p} />
                ) : (
                  <Cite
                    // biome-ignore lint/suspicious/noArrayIndexKey: the same citation may appear twice
                    key={i}
                    cite={p.n}
                    source={p.c}
                    section={p.c.title}
                    onOpen={() => onOpen(p.c)}
                  />
                ),
              )
            : written && <MathText text={written.replace(RAW_MARKER, "")} />}
        </div>
        {busy && written && !answer && <Dots className="mt-3 text-muted" />}
        {answer && (
          <div className="mt-4 text-caption text-muted">
            <div className="flex items-center gap-2">
              <CopyButton label="Copy answer" className="-ml-1" text={() => plain(answer)} />
              <p>
                From {answer.papers} {answer.papers === 1 ? "paper" : "papers"} that matched, by{" "}
                {answer.model}.
              </p>
            </div>
            {papers.length > 0 && (
              <ul className="mt-2 grid gap-1">
                {papers.map((c) => (
                  <li key={c.paper_id}>
                    <button
                      type="button"
                      className="text-left text-ui text-ink hover:underline"
                      onClick={() => onOpen(c)}
                    >
                      {c.title}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      <form onSubmit={submit} className="shrink-0 p-gutter pt-0">
        <div className="flex items-end gap-2 border border-edge bg-surface focus-within:border-accent">
          <textarea
            ref={input}
            value={draft}
            rows={2}
            aria-label="Your question"
            placeholder="Ask across your papers"
            className="max-h-40 min-h-12 flex-1 resize-none bg-transparent px-3 py-2 text-reading text-ink outline-none placeholder:text-muted"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) void submit(e);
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
        <div className="mt-1 flex">
          <ModelPicker />
        </div>
      </form>
    </section>
  );
}

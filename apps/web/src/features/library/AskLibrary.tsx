"use client";

import { BrushCleaning, Search, Trash2, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Cite } from "@/components/Cite";
import { Composer } from "@/components/Composer";
import { CopyButton } from "@/components/CopyButton";
import { CITE_HREF, Markdown } from "@/components/Markdown";
import { MathText } from "@/components/MathText";
import { ModelPicker } from "@/components/ModelPicker";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Dots, Working } from "@/components/ui/Loading";
import { api, explain } from "@/lib/api";
import { useFiling } from "@/stores/filing";
import { notify } from "@/stores/notices";
import type { AssistantStep, LibraryAnswer, LibraryChange, LibraryCitation } from "@/types/library";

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

const byKey = (answer: LibraryAnswer) =>
  new Map((answer.citations ?? []).map((c) => [`${c.paper_id}:${c.sentence_id}`, c]));

/** The answer as markdown, its citations as numbered `#cite-` links the renderer draws. */
function markdownOf(answer: LibraryAnswer): string {
  return pieces(answer)
    .map((p) =>
      typeof p === "string" ? p : ` [${p.n}](${CITE_HREF}${p.c.paper_id}:${p.c.sentence_id})`,
    )
    .join("");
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

/** One saved answer: its question, the answer with numbered citations, and what can be done with it. */
function Answered({
  answer,
  onOpen,
  onForget,
  onChange,
}: {
  answer: LibraryAnswer;
  onOpen: (c: LibraryCitation) => void;
  onForget: () => void;
  onChange: (a: LibraryAnswer) => void;
}) {
  const papers = [...new Map((answer.citations ?? []).map((c) => [c.paper_id, c])).values()];
  return (
    <article className="group/answer mb-6" aria-label={answer.question || "Answer"}>
      {answer.question && <Question text={answer.question} />}
      {!!answer.steps?.length && (
        <details className="mb-3 text-caption text-muted">
          <summary className="cursor-default">
            Looked things up {answer.steps.length} {answer.steps.length === 1 ? "time" : "times"}
          </summary>
          <div className="mt-2">
            <Steps steps={answer.steps} />
          </div>
        </details>
      )}
      <div className="md text-reading leading-relaxed text-ink" data-testid="library-answer">
        <Markdown
          text={markdownOf(answer)}
          cite={(key, n) => {
            const c = byKey(answer).get(key);
            return c ? (
              <Cite cite={n} source={c} section={c.title} onOpen={() => onOpen(c)} />
            ) : null;
          }}
        />
      </div>
      {answer.proposal && <Proposal answer={answer} onChange={onChange} />}
      <div className="mt-3 text-caption text-muted">
        <div className="flex items-center gap-1">
          <CopyButton label="Copy answer" className="-ml-1" text={() => plain(answer)} />
          {answer.id && (
            <IconButton icon={Trash2} size="sm" label="Forget this answer" onClick={onForget} />
          )}
          <p className="ml-1 min-w-0 flex-1">
            {answer.papers > 0
              ? `From ${answer.papers} ${answer.papers === 1 ? "paper" : "papers"} that matched, by ${answer.model}.`
              : `By ${answer.model}.`}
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
    </article>
  );
}

/** The look-ups the assistant made, one quiet line each. */
function Steps({ steps, running = false }: { steps: AssistantStep[]; running?: boolean }) {
  return (
    <ol className="mb-3 grid gap-1 text-caption text-muted" aria-label="Look-ups">
      {steps.map((s, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: steps only ever grow, in order
        <li key={i} className="flex items-start gap-1.5">
          {s.error ? (
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} />
          ) : (
            <Search className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} />
          )}
          <span>
            {s.label}
            {s.result ? ` · ${s.result}` : running ? "…" : ""}
          </span>
        </li>
      ))}
    </ol>
  );
}

const said = ({ action, title, value }: LibraryChange) =>
  ({
    move_to_folder: `Move “${title}” to ${value}`,
    add_to_folder: `Add “${title}” to ${value}`,
    remove_from_folder: `Take “${title}” out of ${value}`,
    add_tag: `Tag “${title}” ${value}`,
    remove_tag: `Remove the tag ${value} from “${title}”`,
  })[action];

/** Changes the assistant proposed, made only when the reader applies them. */
function Proposal({
  answer,
  onChange,
}: {
  answer: LibraryAnswer;
  onChange: (a: LibraryAnswer) => void;
}) {
  const [busy, setBusy] = useState(false);
  const proposal = answer.proposal;
  if (!proposal) return null;
  const act = async (how: "apply" | "undo") => {
    setBusy(true);
    try {
      const id = answer.id ?? "";
      onChange(await (how === "apply" ? api.applyProposal(id) : api.undoProposal(id)));
      useFiling.getState().changed();
    } catch (err) {
      notify({
        text: `Could not ${how === "apply" ? "make" : "undo"} the changes: ${explain(err)}`,
      });
    } finally {
      setBusy(false);
    }
  };
  const state = proposal.state ?? "proposed";
  return (
    <section
      aria-label="Proposed changes"
      className="mt-3 rounded-md border border-line bg-surface px-3 py-2.5"
    >
      <h3 className="font-sans text-caption font-medium text-ink">
        {state === "applied"
          ? "Changes made"
          : state === "undone"
            ? "Changes undone"
            : "Proposed changes"}
      </h3>
      <ul className="mt-1.5 grid gap-1 text-ui text-ink">
        {proposal.changes.map((c) => (
          <li
            key={`${c.paper_id}:${c.action}:${c.value}`}
            className={state === "undone" ? "text-muted line-through" : undefined}
          >
            {said(c)}
          </li>
        ))}
      </ul>
      <div className="mt-2.5 flex items-center gap-2">
        {state === "proposed" && (
          <>
            <Button variant="primary" size="sm" loading={busy} onClick={() => void act("apply")}>
              Apply
            </Button>
            <span className="text-caption text-muted">Nothing changes until you apply.</span>
          </>
        )}
        {state === "applied" && (
          <Button size="sm" loading={busy} onClick={() => void act("undo")}>
            Undo
          </Button>
        )}
      </div>
    </section>
  );
}

const Question = ({ text }: { text: string }) => (
  <p className="mb-4 ml-auto w-fit max-w-[85%] rounded-md border border-line bg-surface px-3 py-2 text-reading whitespace-pre-wrap text-ink">
    {text}
  </p>
);

/** Questions across every paper, from a pane the window keeps beside any tab; answers are kept. */
export function AskLibrary({
  open,
  onClose,
  onOpen,
}: {
  open: boolean;
  onClose: () => void;
  onOpen: (c: LibraryCitation) => void;
}) {
  const [draft, setDraft] = useState("");
  const [history, setHistory] = useState<LibraryAnswer[] | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const [written, setWritten] = useState("");
  const [steps, setSteps] = useState<AssistantStep[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const stop = useRef<AbortController | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const spoken = useRef(false);

  useEffect(() => () => stop.current?.abort(), []);
  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    api.libraryAnswers().then(setHistory, () => setHistory((h) => h ?? []));
  }, [open]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new answer or piece of one scrolls to the end
  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [history?.length, written, asked]);

  const ask = async () => {
    const question = draft.trim();
    if (!question || busy) return;
    stop.current = new AbortController();
    const said = spoken.current;
    spoken.current = false;
    setAsked(question);
    setDraft("");
    setWritten("");
    setSteps([]);
    setProblem(null);
    setBusy(true);
    try {
      await api.askLibrary(
        question,
        (ev) => {
          if (ev.kind === "text") setWritten((w) => w + ev.text);
          else if (ev.kind === "step" && ev.step) {
            const { step, index = 0 } = ev;
            // Text written before a look-up was the model thinking aloud, not the answer.
            setWritten("");
            setSteps((all) => Object.assign([...all], { [index]: step }));
          } else if (ev.kind === "answer" && ev.answer) {
            const done = { ...ev.answer, question: ev.answer.question || question };
            setHistory((h) => [...(h ?? []), done]);
            setAsked(null);
            setWritten("");
            setSteps([]);
          } else if (ev.kind === "error") setProblem(ev.text ?? "Something went wrong.");
        },
        stop.current.signal,
        said,
      );
    } catch (err) {
      if (!stop.current.signal.aborted) setProblem(explain(err));
    } finally {
      setBusy(false);
    }
  };

  const forget = async (a: LibraryAnswer) => {
    setHistory((h) => (h ?? []).filter((x) => x.id !== a.id));
    try {
      await api.forgetLibraryAnswer(a.id ?? "");
    } catch (err) {
      setHistory((h) =>
        [...(h ?? []), a].sort((x, y) => (x.created_at ?? "").localeCompare(y.created_at ?? "")),
      );
      notify({ text: `Could not forget the answer: ${explain(err)}` });
    }
  };

  const clear = async () => {
    const before = history ?? [];
    setHistory([]);
    try {
      await api.clearLibraryAnswers();
    } catch (err) {
      setHistory(before);
      notify({ text: `Could not clear the answers: ${explain(err)}` });
    }
  };

  const empty = !history?.length && !asked;

  return (
    <section aria-label="Ask the library" className="flex h-full min-h-0 flex-col bg-page">
      {/* Drawn as a dock window's title row, so it reads as one of them. */}
      <div className="flex h-[calc(var(--control)+8px)] shrink-0 items-center gap-1 border-b border-line pr-2 pl-2.5">
        <h2 className="flex-1 font-sans text-caption font-medium text-ink">Ask the library</h2>
        {!!history?.length && !busy && (
          <IconButton
            icon={BrushCleaning}
            size="sm"
            label="Clear every answer"
            onClick={() => void clear()}
          />
        )}
        <IconButton
          icon={X}
          size="sm"
          label="Close"
          className="size-5! rounded-full! bg-hover hover:bg-pressed"
          onClick={onClose}
        />
      </div>
      <div ref={log} className="min-h-0 flex-1 overflow-y-auto px-gutter py-4" aria-live="polite">
        {empty && (
          <p className="text-ui text-muted">
            Ask about anything across your papers. The assistant searches them, reads their maps and
            passages, and cites the sentences its answer rests on. Answers are kept here until you
            clear them.
          </p>
        )}
        {history?.map((a) => (
          <Answered
            key={a.id || a.question}
            answer={a}
            onOpen={onOpen}
            onForget={() => void forget(a)}
            onChange={(next) =>
              setHistory((h) => (h ?? []).map((x) => (x.id === next.id ? next : x)))
            }
          />
        ))}
        {asked && <Question text={asked} />}
        {asked && steps.length > 0 && <Steps steps={steps} running={busy} />}
        {busy && !written && <Working label="Searching the library" />}
        {problem && (
          <p role="alert" className="text-ui text-ink">
            {problem}
          </p>
        )}
        {asked && written && (
          <div className="text-reading leading-relaxed whitespace-pre-wrap text-ink">
            <MathText text={written.replace(RAW_MARKER, "")} />
          </div>
        )}
        {busy && written && <Dots className="mt-3 text-muted" />}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask();
        }}
        className="relative isolate shrink-0 p-gutter pt-0"
      >
        <Composer
          inputRef={input}
          value={draft}
          placeholder="Ask across your papers"
          busy={busy}
          onChange={(text) => {
            if (!text.trim()) spoken.current = false;
            setDraft(text);
          }}
          onSend={() => void ask()}
          onDictate={() => {
            spoken.current = true;
          }}
          onStop={() => stop.current?.abort()}
        />
        <div className="mt-1 flex">
          <ModelPicker />
        </div>
      </form>
    </section>
  );
}

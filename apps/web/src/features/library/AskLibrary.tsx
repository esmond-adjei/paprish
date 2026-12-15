"use client";

import {
  BookOpen,
  ChevronRight,
  ExternalLink,
  LibraryBig,
  Plus,
  RotateCcw,
  Search,
  SquarePen,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ChatList } from "@/components/ChatList";
import { Cite } from "@/components/Cite";
import { Composer } from "@/components/Composer";
import { CopyButton } from "@/components/CopyButton";
import { CITE_HREF, Markdown } from "@/components/Markdown";
import { MathText } from "@/components/MathText";
import { ModelPicker } from "@/components/ModelPicker";
import { answerLogo, ProviderLogo, shortModel } from "@/components/ProviderLogo";
import { Thinking } from "@/components/Thinking";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Dots, Working } from "@/components/ui/Loading";
import { api, explain } from "@/lib/api";
import { paperMeta } from "@/lib/describe";
import { useReadTo } from "@/lib/readTo";
import { useFiling } from "@/stores/filing";
import { notify } from "@/stores/notices";
import type {
  AssistantStep,
  LibraryAnswer,
  LibraryChange,
  LibraryCitation,
  LibraryThread,
  PaperRecord,
  PaperSuggestion,
} from "@/types/library";
import { ReadBar } from "./PaperRow";
import { MapReady } from "./parts";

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

/** One saved answer, laid out as the paper's chat lays out a turn. */
function Answered({
  answer,
  latest,
  paperOf,
  heldOf,
  onOpen,
  onOpenPaper,
  onRetry,
  onChange,
}: {
  answer: LibraryAnswer;
  latest: boolean;
  paperOf: (id: string) => PaperRecord | undefined;
  heldOf: (s: PaperSuggestion) => PaperRecord | undefined;
  onOpen: (c: LibraryCitation) => void;
  onOpenPaper: (paperId: string) => void;
  onRetry?: () => void;
  onChange: (a: LibraryAnswer) => void;
}) {
  const papers = [...new Map((answer.citations ?? []).map((c) => [c.paper_id, c])).values()];
  const steps = answer.steps ?? [];
  return (
    <article className="group/answer mb-5" aria-label={answer.question || "Answer"}>
      {answer.question && <Question text={answer.question} />}
      {answer.thinking && <Thinking text={answer.thinking} live={false} />}
      {steps.length > 0 && (
        <Fold label={`Looked things up ${steps.length} ${steps.length === 1 ? "time" : "times"}`}>
          <Steps steps={steps} />
        </Fold>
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
      {(answer.suggestions?.length ?? 0) > 0 && (
        <ul className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-2" aria-label="Papers to read">
          {answer.suggestions?.map((s) => (
            <SuggestedPaper
              key={s.arxiv_id ?? s.doi ?? s.title}
              suggestion={s}
              held={heldOf(s)}
              onOpen={onOpenPaper}
            />
          ))}
        </ul>
      )}
      {papers.length > 0 && (
        <ul className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-1.5" aria-label="Papers cited">
          {papers.map((c) => (
            <CitedPaper
              key={c.paper_id}
              cite={c}
              paper={paperOf(c.paper_id)}
              onOpen={() => onOpen(c)}
            />
          ))}
        </ul>
      )}
      <div
        className={`mt-1 flex min-h-control-sm items-center gap-2 text-caption text-muted ${latest ? "" : "opacity-0"} transition-opacity duration-150 group-focus-within/answer:opacity-100 group-hover/answer:opacity-100`}
      >
        <CopyButton label="Copy answer" className="-ml-1" text={() => plain(answer)} />
        {onRetry && (
          <IconButton icon={RotateCcw} size="sm" label="Answer again" onClick={onRetry} />
        )}
        <span
          className="ml-auto flex min-w-0 items-center gap-1.5"
          title={
            answer.papers > 0
              ? `${answer.model}, from ${answer.papers} ${answer.papers === 1 ? "paper" : "papers"}`
              : answer.model
          }
        >
          <ProviderLogo id={answerLogo(answer.model)} name={answer.model} />
          <span className="fade-end">{shortModel(answer.model)}</span>
        </span>
      </div>
    </article>
  );
}

/** A cited paper as the library lists it: title, then who, when and where it is filed. */
function CitedPaper({
  cite,
  paper,
  onOpen,
}: {
  cite: LibraryCitation;
  paper?: PaperRecord;
  onOpen: () => void;
}) {
  const read = useReadTo(cite.paper_id, paper?.page_count);
  const meta = paper
    ? [paperMeta(paper), paper.collections?.length ? paper.collections.join(", ") : null]
        .filter(Boolean)
        .join(" · ")
    : "";
  const title = paper?.title ?? cite.title;
  return (
    <li className="min-w-0">
      <button
        type="button"
        className="block w-full min-w-0 overflow-hidden rounded-md border border-line bg-surface px-3 py-2 text-left hover:border-line-strong hover:bg-hover"
        onClick={onOpen}
      >
        <span className="line-clamp-2 text-ui font-medium text-ink" title={title}>
          {title}
        </span>
        {meta && (
          <span className="mt-0.5 flex min-w-0 items-center gap-2 text-caption text-muted">
            <span className="min-w-0 flex-1 fade-end">{meta}</span>
            {read && <ReadBar read={read} />}
            {paper && <MapReady paper={paper} />}
          </span>
        )}
      </button>
    </li>
  );
}

/** A paper found outside the library: why it was suggested, and a click to add it from arXiv. */
function SuggestedPaper({
  suggestion: s,
  held,
  onOpen,
}: {
  suggestion: PaperSuggestion;
  held?: PaperRecord;
  onOpen: (paperId: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const have = added ?? held?.id ?? null;
  const authors = s.authors ?? [];
  const meta = [
    authors.length ? authors.slice(0, 2).join(", ") + (authors.length > 2 ? " et al." : "") : null,
    s.year,
    s.cited_by != null ? `cited by ${s.cited_by.toLocaleString()}` : null,
    s.source,
  ]
    .filter(Boolean)
    .join(" · ");
  const add = async () => {
    if (!s.arxiv_id) return;
    setAdding(true);
    setProblem(null);
    try {
      setAdded((await api.addArxiv(s.arxiv_id)).paper.id);
    } catch (e) {
      setProblem(explain(e));
    } finally {
      setAdding(false);
    }
  };
  return (
    <li className="grid min-w-0 gap-1.5 rounded-md border border-line bg-surface px-3 py-2.5">
      <span className="line-clamp-2 text-ui font-medium text-ink" title={s.title}>
        {s.title}
      </span>
      {meta && <span className="fade-end text-caption whitespace-nowrap text-muted">{meta}</span>}
      {s.why && <span className="text-caption text-body">{s.why}</span>}
      {s.abstract && (
        <details className="group/abstract text-caption">
          <summary className="w-fit cursor-pointer text-muted hover:text-ink">Abstract</summary>
          <p className="mt-1 text-body">{s.abstract}</p>
        </details>
      )}
      <span className="flex flex-wrap items-center gap-2 pt-0.5">
        {have ? (
          <Button size="sm" icon={BookOpen} onClick={() => onOpen(have)}>
            {added ? "Added. Open" : "In your library. Open"}
          </Button>
        ) : s.arxiv_id ? (
          <Button size="sm" icon={Plus} disabled={adding} onClick={() => void add()}>
            {adding ? "Adding…" : "Add to library"}
          </Button>
        ) : null}
        {s.url && (
          <a
            href={s.url}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1 text-caption text-body hover:text-accent"
          >
            <ExternalLink className="size-3.5" strokeWidth={1.75} aria-hidden />
            {s.arxiv_id ? "On arXiv" : "Its page"}
          </a>
        )}
        {problem && (
          <span role="alert" className="text-caption text-danger">
            {problem}
          </span>
        )}
      </span>
    </li>
  );
}

/** A quiet row that opens what is under it, as the chat's reasoning does. */
function Fold({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mb-3">
      <button
        type="button"
        aria-expanded={open}
        className="-ml-1 flex h-control-sm items-center gap-1 px-1 text-caption text-muted hover:text-ink"
        onClick={() => setOpen((o) => !o)}
      >
        <ChevronRight
          className={`size-3.5 transition-transform ${open ? "rotate-90" : ""}`}
          strokeWidth={2}
          aria-hidden
        />
        {label}
      </button>
      {open && <div className="mt-1">{children}</div>}
    </div>
  );
}

/** The look-ups the assistant made, one quiet line each, opening to what came back. */
function Steps({ steps, running = false }: { steps: AssistantStep[]; running?: boolean }) {
  return (
    <ol className="mb-3 grid gap-0.5" aria-label="Look-ups">
      {steps.map((s, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: steps only ever grow, in order
        <StepLine key={i} step={s} running={running} />
      ))}
    </ol>
  );
}

function StepLine({ step, running }: { step: AssistantStep; running: boolean }) {
  const [open, setOpen] = useState(false);
  const Icon = step.error ? TriangleAlert : Search;
  const line = (
    <>
      <Icon className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
      <span>
        {step.label}
        {step.result ? ` · ${step.result}` : running ? "…" : ""}
      </span>
    </>
  );
  const quiet = "flex items-start gap-1.5 text-left text-caption text-muted";
  if (!step.detail) return <li className={quiet}>{line}</li>;
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        className={`${quiet} -ml-1 rounded-xs px-1 hover:text-ink`}
        onClick={() => setOpen((o) => !o)}
      >
        {line}
      </button>
      {open && (
        <div className="my-1 ml-1.5 max-h-60 overflow-y-auto border-l-2 border-line pl-3 text-caption leading-relaxed whitespace-pre-wrap text-muted">
          {step.detail}
        </div>
      )}
    </li>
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

/** Conversations across every paper, from a pane the window keeps beside any tab. */
export function AskLibrary({
  open,
  onClose,
  onOpen,
  onOpenPaper,
}: {
  open: boolean;
  onClose: () => void;
  onOpen: (c: LibraryCitation) => void;
  onOpenPaper: (paperId: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const [threads, setThreads] = useState<LibraryThread[] | null>(null);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [history, setHistory] = useState<LibraryAnswer[] | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const [written, setWritten] = useState("");
  const [thinking, setThinking] = useState("");
  const [steps, setSteps] = useState<AssistantStep[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const stop = useRef<AbortController | null>(null);
  const openId = useRef<string | null>(null);
  const loaded = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const spoken = useRef(false);
  const [papers, setPapers] = useState<Map<string, PaperRecord>>(new Map());
  const filed = useFiling((s) => s.tick);

  const refreshThreads = useCallback(() => api.libraryThreads().then(setThreads, () => {}), []);

  const openThread = useCallback(async (id: string | null) => {
    stop.current?.abort();
    openId.current = id;
    setThreadId(id);
    setDeleting(false);
    setProblem(null);
    setAsked(null);
    setHistory(id ? null : []);
    if (!id) return;
    try {
      const list = await api.libraryThread(id);
      if (openId.current === id) setHistory(list);
    } catch (err) {
      if (openId.current !== id) return;
      setHistory([]);
      setProblem(explain(err));
    }
  }, []);

  useEffect(() => () => stop.current?.abort(), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: refiled papers and new answers fetch the cards' details again
  useEffect(() => {
    if (!open) return;
    api.papers().then(
      (list) => setPapers(new Map(list.map((p) => [p.id, p]))),
      () => {},
    );
  }, [open, filed, history?.length]);
  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    api.libraryThreads().then(
      (list) => {
        setThreads(list);
        if (loaded.current) return;
        loaded.current = true;
        void openThread(list[0]?.id ?? null);
      },
      () => {
        setThreads((t) => t ?? []);
        setHistory((h) => h ?? []);
      },
    );
  }, [open, openThread]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new answer or piece of one scrolls to the end
  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [history?.length, written, asked, steps.length]);

  const ask = async (text = draft) => {
    const question = text.trim();
    if (!question || busy) return;
    const controller = new AbortController();
    stop.current = controller;
    const said = spoken.current;
    spoken.current = false;
    setAsked(question);
    if (text === draft) setDraft("");
    setWritten("");
    setThinking("");
    setSteps([]);
    setProblem(null);
    setBusy(true);
    try {
      await api.askLibrary(
        question,
        openId.current,
        (ev) => {
          if (ev.kind === "thinking") setThinking((t) => t + ev.text);
          else if (ev.kind === "text") setWritten((w) => w + ev.text);
          else if (ev.kind === "step" && ev.step) {
            const { step, index = 0 } = ev;
            // Text written before a look-up was the model thinking aloud, not the answer.
            setWritten("");
            setSteps((all) => Object.assign([...all], { [index]: step }));
          } else if (ev.kind === "answer" && ev.answer) {
            const done = { ...ev.answer, question: ev.answer.question || question };
            openId.current = done.thread_id || openId.current;
            setThreadId(openId.current);
            setHistory((h) => [...(h ?? []), done]);
            setAsked(null);
            setWritten("");
            setThinking("");
            setSteps([]);
            void refreshThreads();
          } else if (ev.kind === "error") setProblem(ev.text ?? "Something went wrong.");
        },
        controller.signal,
        said,
      );
    } catch (err) {
      if (!controller.signal.aborted) setProblem(explain(err));
    } finally {
      if (stop.current === controller) setBusy(false);
    }
  };

  const again = async (a: LibraryAnswer) => {
    if (busy || !a.id) return;
    setHistory((h) => (h ?? []).filter((x) => x.id !== a.id));
    try {
      await api.forgetLibraryAnswer(a.id);
    } catch (err) {
      setHistory((h) => [...(h ?? []), a]);
      notify({ text: `Could not ask again: ${explain(err)}` });
      return;
    }
    void ask(a.question);
  };

  const remove = async () => {
    const id = openId.current;
    setDeleting(false);
    if (!id) return;
    try {
      await api.deleteLibraryThread(id);
      const left = (threads ?? []).filter((t) => t.id !== id);
      setThreads(left);
      void openThread(left[0]?.id ?? null);
    } catch (err) {
      notify({ text: `Could not delete the conversation: ${explain(err)}` });
    }
  };

  const empty = !history?.length && !asked;

  return (
    <section aria-label="Ask the library" className="flex h-full min-h-0 flex-col bg-page">
      {/* Drawn as a dock window's title row, so it reads as one of them. */}
      <div className="flex h-[calc(var(--control)+8px)] shrink-0 items-center gap-1 border-b border-line pr-2 pl-2.5">
        <h2 className="shrink-0" title="Ask the library">
          <LibraryBig className="size-4 text-icon" strokeWidth={1.75} aria-hidden />
          <span className="sr-only">Ask the library</span>
        </h2>
        <div className="flex min-w-0 flex-1">
          <ChatList
            threads={threads}
            current={threadId}
            onPick={(id) => void openThread(id)}
            onOpen={() => void refreshThreads()}
            onRename={async (id, title) => {
              setThreads((list) => list?.map((t) => (t.id === id ? { ...t, title } : t)) ?? null);
              try {
                await api.renameLibraryThread(id, title);
              } catch (err) {
                notify({ text: `Could not rename the conversation: ${explain(err)}` });
              }
              void refreshThreads();
            }}
          />
        </div>
        {deleting && threadId ? (
          <>
            <Button variant="danger" size="sm" onClick={() => void remove()}>
              Delete
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setDeleting(false)}>
              Keep
            </Button>
          </>
        ) : (
          <>
            <IconButton
              icon={SquarePen}
              size="sm"
              label="New conversation"
              disabled={threadId === null && !busy}
              onClick={() => {
                void openThread(null);
                input.current?.focus();
              }}
            />
            {threadId && (
              <IconButton
                icon={Trash2}
                size="sm"
                label="Delete this conversation"
                onClick={() => setDeleting(true)}
              />
            )}
          </>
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
        {empty && history !== null && (
          <p className="text-ui text-muted">
            Ask about anything across your papers. The assistant searches them, reads their maps and
            passages, and cites the sentences its answer rests on. It can also propose moving and
            tagging papers, which happens only when you apply it, and find new papers on arXiv and
            OpenAlex for you to add.
          </p>
        )}
        {history?.map((a, i) => (
          <Answered
            key={a.id || a.question}
            answer={a}
            latest={i === history.length - 1 && !asked}
            paperOf={(id) => papers.get(id)}
            heldOf={(sug) =>
              (sug.paper_id ? papers.get(sug.paper_id) : undefined) ??
              [...papers.values()].find(
                (p) => sug.arxiv_id && p.arxiv_id?.replace(/v\d+$/, "") === sug.arxiv_id,
              )
            }
            onOpen={onOpen}
            onOpenPaper={onOpenPaper}
            onRetry={
              i === history.length - 1 && !busy && !a.proposal ? () => void again(a) : undefined
            }
            onChange={(next) =>
              setHistory((h) => (h ?? []).map((x) => (x.id === next.id ? next : x)))
            }
          />
        ))}
        {asked && <Question text={asked} />}
        {asked && thinking && <Thinking text={thinking} live={busy && !written} />}
        {asked && steps.length > 0 && <Steps steps={steps} running={busy} />}
        {busy && !written && !thinking && <Working label="Searching the library" />}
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
          placeholder={threadId ? "Ask a follow-up" : "Ask across your papers"}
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

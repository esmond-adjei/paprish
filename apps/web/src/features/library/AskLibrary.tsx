"use client";

import {
  Compass,
  FolderTree,
  GitCompareArrows,
  RotateCcw,
  SquarePen,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChatList } from "@/components/ChatList";
import { Cite } from "@/components/Cite";
import { Composer } from "@/components/Composer";
import { CopyButton } from "@/components/CopyButton";
import { CITE_HREF, Markdown } from "@/components/Markdown";
import { MathText } from "@/components/MathText";
import { ModelPicker } from "@/components/ModelPicker";
import { answerLogo, ProviderLogo, shortModel } from "@/components/ProviderLogo";
import { SpeechControls } from "@/components/SpeechControls";
import { StarterCard } from "@/components/StarterCard";
import { Thinking } from "@/components/Thinking";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Dots, Working } from "@/components/ui/Loading";
import { Stop } from "@/components/ui/Stop";
import { LibraryChat } from "@/components/ui/WindowIcons";
import { useFollow } from "@/hooks/useFollow";
import { api, explain } from "@/lib/api";
import { paperMeta } from "@/lib/describe";
import { useReadTo } from "@/lib/readTo";
import { useFiling } from "@/stores/filing";
import { notify } from "@/stores/notices";
import { useCanSpeak } from "@/stores/speech";
import { useVoice } from "@/stores/voice";
import type {
  AssistantStep,
  LibraryAnswer,
  LibraryCitation,
  LibraryThread,
  PaperRecord,
  PaperSuggestion,
} from "@/types/library";
import { LookUps } from "./LookUps";
import { ReadBar } from "./PaperRow";
import { Proposal } from "./Proposal";
import { MapReady } from "./parts";
import { Suggestions } from "./Suggestions";

// Marks in an answer still being written: whole, grouped as "[1:s0002, 2:s0004-s0006]", or cut off at the end.
const RAW_MARKER =
  /\s*\[\d+:s\d{4}(?:\s*[,;\u2013\u2014-]\s*(?:\d+:)?s\d{4})*\s*\]|\s*\[(?:\d+(?::(?:s[\ds:,;\u2013\u2014\s-]*)?)?)?$/gi;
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

const ALOUD = "library:";

const readAloud = (answer: LibraryAnswer) =>
  useVoice.getState().read(`${ALOUD}${answer.id}`, answer.content.replace(MARKER, ""));

/** One saved answer, laid out as the paper's chat lays out a turn. */
function Answered({
  answer,
  latest,
  listen,
  paperOf,
  paperNamed,
  heldOf,
  onOpen,
  onOpenPaper,
  onRetry,
  onChange,
}: {
  answer: LibraryAnswer;
  latest: boolean;
  /** The voice is ready to read answers aloud. */
  listen: boolean;
  paperOf: (id: string) => PaperRecord | undefined;
  paperNamed: (title: string) => PaperRecord | undefined;
  heldOf: (s: PaperSuggestion) => PaperRecord | undefined;
  onOpen: (c: LibraryCitation) => void;
  onOpenPaper: (paperId: string) => void;
  onRetry?: () => void;
  onChange: (a: LibraryAnswer) => void;
}) {
  const papers = [...new Map((answer.citations ?? []).map((c) => [c.paper_id, c])).values()];
  const steps = answer.steps ?? [];
  const reading = useVoice((s) => s.reading === `${ALOUD}${answer.id}`);
  return (
    <article className="group/answer mb-5" aria-label={answer.question || "Answer"}>
      {answer.question && <Question text={answer.question} />}
      {answer.thinking && <Thinking text={answer.thinking} live={false} />}
      {steps.length > 0 && <LookUps steps={steps} paperNamed={paperNamed} />}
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
      {answer.proposal && (
        <Proposal answer={answer} paperOf={paperOf} onOpenPaper={onOpenPaper} onChange={onChange} />
      )}
      {answer.suggestions && answer.suggestions.length > 0 && (
        <Suggestions suggestions={answer.suggestions} heldOf={heldOf} onOpen={onOpenPaper} />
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
        className={`mt-1 flex min-h-control-sm items-center gap-2 text-caption text-muted ${reading || latest ? "" : "opacity-0"} transition-opacity duration-150 group-focus-within/answer:opacity-100 group-hover/answer:opacity-100`}
      >
        {listen && answer.id && (
          <IconButton
            icon={reading ? Stop : Volume2}
            size="sm"
            className="-ml-1"
            label={reading ? "Stop reading aloud" : "Listen"}
            pressed={reading}
            onClick={() => (reading ? useVoice.getState().stop() : readAloud(answer))}
          />
        )}
        <CopyButton
          label="Copy answer"
          className={listen ? "" : "-ml-1"}
          text={() => plain(answer)}
        />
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
        <span className="fade-lines-2 text-ui font-medium text-ink" title={title}>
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

const Question = ({ text }: { text: string }) => (
  <p className="mb-4 ml-auto w-fit max-w-[85%] rounded-md border border-line bg-surface px-3 py-2 text-reading whitespace-pre-wrap text-ink">
    {text}
  </p>
);

const NONE: Map<string, PaperRecord> = new Map();

const STARTERS = [
  { icon: GitCompareArrows, text: "Where do my papers disagree?" },
  { icon: Compass, text: "Find new papers related to mine" },
  { icon: FolderTree, text: "Sort my papers into folders" },
];

/** The middle of a new conversation: what can be asked here. */
function Welcome({ bare, onAsk }: { bare: boolean; onAsk: (question: string) => void }) {
  return (
    <div className="mx-auto flex min-h-full w-full max-w-sm flex-col items-center justify-center pb-6">
      <LibraryChat className="size-9" strokeWidth={1.75} aria-hidden />
      <h3 className="mt-5 text-center font-sans text-title font-medium text-ink">
        Ask across your papers
      </h3>
      {bare ? (
        <p className="mt-2 text-center text-ui text-muted">Add a paper to the library first.</p>
      ) : (
        <ul aria-label="Questions to start with" className="mt-6 flex w-full flex-col gap-2">
          {STARTERS.map((s) => (
            <li key={s.text}>
              <StarterCard {...s} onAsk={onAsk} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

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
  const { log, onScroll, follow } = useFollow();
  const spoken = useRef(false);
  const voice = useCanSpeak();
  const voiceNow = useRef(voice);
  useEffect(() => {
    voiceNow.current = voice;
  }, [voice]);
  const playing = useVoice((s) => s.reading?.startsWith(ALOUD) ?? false);
  // With the pane closed there would be no controls left to stop it.
  useEffect(() => {
    if (!open && useVoice.getState().reading?.startsWith(ALOUD)) useVoice.getState().stop();
  }, [open]);
  const [held, setHeld] = useState<Map<string, PaperRecord> | null>(null);
  const papers = held ?? NONE;
  const filed = useFiling((s) => s.tick);

  const refreshThreads = useCallback(() => api.libraryThreads().then(setThreads, () => {}), []);

  const openThread = useCallback(
    async (id: string | null) => {
      stop.current?.abort();
      openId.current = id;
      follow();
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
    },
    [follow],
  );

  useEffect(() => () => stop.current?.abort(), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: refiled papers and new answers fetch the cards' details again
  useEffect(() => {
    if (!open) return;
    api.papers().then(
      (list) => setHeld(new Map(list.map((p) => [p.id, p]))),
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
        // A question sent before the conversations arrived starts its own; opening one would cancel it.
        if (stop.current) return setHistory((h) => h ?? []);
        void openThread(list[0]?.id ?? null);
      },
      () => {
        setThreads((t) => t ?? []);
        setHistory((h) => h ?? []);
      },
    );
  }, [open, openThread]);
  const ask = async (text = draft) => {
    const question = text.trim();
    if (!question || busy) return;
    const controller = new AbortController();
    stop.current = controller;
    const said = spoken.current;
    spoken.current = false;
    follow();
    const fail = (why: string) => {
      setProblem(why);
      if (input.current?.value.trim()) return;
      setDraft(question);
      spoken.current = said;
    };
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
            if (said && voiceNow.current && useVoice.getState().speakSpoken) readAloud(done);
          } else if (ev.kind === "error") fail(ev.text ?? "Something went wrong.");
        },
        controller.signal,
        said,
      );
    } catch (err) {
      if (!controller.signal.aborted) fail(explain(err));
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
      notify({ text: `Couldn't ask again: ${explain(err)}` });
      return;
    }
    void ask(a.question);
  };

  const remove = async (id = openId.current) => {
    setDeleting(false);
    if (!id) return;
    try {
      await api.deleteLibraryThread(id);
      const left = (threads ?? []).filter((t) => t.id !== id);
      setThreads(left);
      if (id === openId.current) void openThread(left[0]?.id ?? null);
    } catch (err) {
      notify({ text: `Couldn't delete the conversation: ${explain(err)}` });
    }
  };

  const empty = !history?.length && !asked;
  const paperNamed = (title: string) => [...papers.values()].find((p) => p.title === title);

  return (
    <section aria-label="Library Agent" className="flex h-full min-h-0 flex-col bg-page">
      {/* Drawn as a dock window's title row, so it reads as one of them. */}
      <div className="flex h-[calc(var(--control)+8px)] shrink-0 items-center gap-1 border-b border-line pr-2 pl-2.5">
        <h2 className="shrink-0" title="Library Agent">
          <LibraryChat className="size-4" strokeWidth={1.75} aria-hidden />
          <span className="sr-only">Library Agent</span>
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
                notify({ text: `Couldn't rename the conversation: ${explain(err)}` });
              }
              void refreshThreads();
            }}
            onDelete={(id) => void remove(id)}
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
                danger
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
      <div
        ref={log}
        onScroll={onScroll}
        className={`min-h-0 flex-1 overflow-y-auto px-gutter pt-4 ${playing ? "pb-28" : "pb-4"}`}
        aria-live="polite"
      >
        {empty && history !== null && (
          <Welcome bare={held?.size === 0} onAsk={(q) => void ask(q)} />
        )}
        {history?.map((a, i) => (
          <Answered
            key={a.id || a.question}
            answer={a}
            latest={i === history.length - 1 && !asked}
            listen={voice}
            paperOf={(id) => papers.get(id)}
            paperNamed={paperNamed}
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
        {asked && steps.length > 0 && (
          <LookUps steps={steps} running={busy} paperNamed={paperNamed} />
        )}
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
        {playing && (
          <SpeechControls className="absolute bottom-full left-1/2 mb-5 -translate-x-1/2 shadow-overlay" />
        )}
        <Composer
          inputRef={input}
          value={draft}
          placeholder={threadId ? "Ask a follow-up" : "Ask a question"}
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

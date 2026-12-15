"use client";

import { ArrowDown, ArrowUpRight, MessageCircleQuestion, SquarePen, Trash2, X } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVoiceReady } from "whisper-live-client/react";
import { Composer } from "@/components/Composer";
import { ModelPicker } from "@/components/ModelPicker";
import { PanelEmpty } from "@/components/PanelEmpty";
import { PanelHeader } from "@/components/PanelHeader";
import { SpeechControls } from "@/components/SpeechControls";
import { useTabActive } from "@/components/TabActions";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Working } from "@/components/ui/Loading";
import { api, explain } from "@/lib/api";
import { type ChatContext, useAsk } from "@/stores/ask";
import { editsFor, useEdits } from "@/stores/edits";
import { notify } from "@/stores/notices";
import { SPEECH_URL, useVoice } from "@/stores/voice";
import type { DocModel } from "@/types/docmodel";
import type { ChatCitation, ChatEvent, ChatMessage, ChatThread } from "@/types/library";
import type { SourceSpan } from "@/types/papergraph";
import { noteText } from "./answer";
import { ChatList } from "./ChatList";
import { Answer, Question } from "./Messages";

/** Offered when the paper's own questions could not be made. */
const SUGGESTIONS = [
  "What is the main finding?",
  "Explain the method in plain words.",
  "What are the limitations?",
];

/** An answer being written in the open conversation. */
/** The answer being written, with the sentences found for it before the model began. */
type Live = { text: string; thinking: string; sources?: ChatCitation[] };

// Pictures are sent to the model but never saved, so the question shows its own only while the page stays open.
const pictures = new Map<string, string>();

const done = (list: ChatMessage[]) => list.filter((m) => m.status !== "writing");

const READING = "mx-auto w-full max-w-[46rem]";

export function ChatPanel({
  paperId,
  doc,
  onOpenSource,
}: {
  paperId: string;
  doc: DocModel | null;
  onOpenSource?: (spans: SourceSpan[]) => void;
}) {
  const active = useTabActive();
  const [threads, setThreads] = useState<ChatThread[] | null>(null);
  const [chatId, setChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [draft, setDraft] = useState("");
  // A hands-free question is sent just after its last words land, before a render could pass them on.
  const draftNow = useRef(draft);
  useEffect(() => {
    draftNow.current = draft;
  }, [draft]);
  const [context, setContext] = useState<ChatContext | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  // The stream being read; closing it leaves the answer running on the server.
  const reading = useRef<AbortController | null>(null);
  const openId = useRef<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const [footHeight, setFootHeight] = useState(0);
  // Far enough from the end that the latest turn is out of sight.
  const [far, setFar] = useState(false);
  // Measured when the reader scrolls, not after text lands, so a big chunk never stops the follow.
  const following = useRef(true);
  const measure = () => {
    const el = log.current;
    if (!el) return;
    const left = el.scrollHeight - el.scrollTop - el.clientHeight;
    following.current = left < 160;
    setFar(left > el.clientHeight * 0.75);
  };
  // A callback ref, as the footer mounts only once the panel has loaded.
  const foot = useCallback((el: HTMLFormElement | null) => {
    if (!el) return;
    const watch = new ResizeObserver(() => setFootHeight(el.offsetHeight));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // Whether the question in the box was dictated; its answer is then read aloud.
  const spoken = useRef(false);
  const voice = useVoiceReady(SPEECH_URL);
  // An answer read aloud while it is written has no id of its own yet.
  const writingId = `writing:${paperId}`;
  const readingHere = useVoice(
    (s) =>
      s.reading !== null &&
      (s.reading === writingId || (messages ?? []).some((m) => m.id === s.reading)),
  );
  const [suggested, setSuggested] = useState<string[] | null>(null);
  useEffect(() => {
    let alive = true;
    setSuggested(null);
    api.suggestions(paperId).then(
      (s) => alive && setSuggested(s.questions.length ? s.questions : SUGGESTIONS),
      () => alive && setSuggested(SUGGESTIONS),
    );
    return () => {
      alive = false;
    };
  }, [paperId]);
  const voiceNow = useRef(voice);
  useEffect(() => {
    voiceNow.current = voice;
  }, [voice]);
  const pendingTick = useAsk((s) => s.pending?.tick);
  const busy = live !== null;

  const refreshThreads = useCallback(
    () => api.chats(paperId).then(setThreads, () => {}),
    [paperId],
  );

  /** Applies one streamed event; returns true once the answer is saved or has failed. */
  const apply = useCallback(
    (e: ChatEvent) => {
      const m = e.message;
      if (e.kind === "question" && m) {
        openId.current = m.chat_id;
        setChatId(m.chat_id);
        setMessages((list) => [...(list ?? []), m]);
        setThreads((list) =>
          list?.some((t) => t.id === m.chat_id)
            ? list
            : [
                {
                  id: m.chat_id,
                  paper_id: m.paper_id,
                  title: m.content,
                  writing: true,
                  created_at: m.created_at,
                  updated_at: m.created_at,
                },
                ...(list ?? []),
              ],
        );
        void refreshThreads();
      } else if (e.kind === "writing" && m) {
        setLive({ text: m.content, thinking: m.thinking ?? "" });
      } else if (e.kind === "sources") {
        setLive((l) => ({ text: l?.text ?? "", thinking: l?.thinking ?? "", sources: e.sources }));
      } else if (e.kind === "thinking") {
        setLive((l) => ({ ...l, text: l?.text ?? "", thinking: (l?.thinking ?? "") + e.text }));
      } else if (e.kind === "text") {
        setLive((l) => ({ ...l, text: (l?.text ?? "") + e.text, thinking: l?.thinking ?? "" }));
      } else if (e.kind === "answer" && m) {
        setMessages((list) => [...(list ?? []).filter((x) => x.id !== m.id), m]);
        setLive(null);
        void refreshThreads();
      } else if (e.kind === "error") {
        setProblem(e.text || "The model could not answer.");
        setLive(null);
      }
    },
    [refreshThreads],
  );

  const join = useCallback(
    async (id: string) => {
      const controller = new AbortController();
      reading.current = controller;
      setLive({ text: "", thinking: "" });
      try {
        await api.followAnswer(paperId, id, apply, controller.signal);
      } catch (e) {
        if (!controller.signal.aborted) setProblem(explain(e));
      }
      if (reading.current !== controller) return;
      reading.current = null;
      setLive(null);
      if (openId.current === id)
        api.chat(paperId, id).then(
          (l) => setMessages(done(l)),
          () => {},
        );
    },
    [paperId, apply],
  );

  const open = useCallback(
    async (id: string | null) => {
      reading.current?.abort();
      reading.current = null;
      setLive(null);
      openId.current = id;
      following.current = true;
      setChatId(id);
      setProblem(null);
      setDeleting(false);
      if (id === null) {
        setMessages([]);
        return;
      }
      setMessages(null);
      try {
        const list = await api.chat(paperId, id);
        if (openId.current !== id) return;
        setMessages(done(list));
        if (list.at(-1)?.status === "writing") void join(id);
      } catch (e) {
        if (openId.current === id) setProblem(explain(e));
      }
    },
    [paperId, join],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: loads once per paper
  useEffect(() => {
    let alive = true;
    api.chats(paperId).then(
      (list) => {
        if (!alive) return;
        setThreads(list);
        void open(list[0]?.id ?? null);
      },
      (e) => alive && setProblem(explain(e)),
    );
    return () => {
      alive = false;
      reading.current?.abort();
      reading.current = null;
    };
  }, [paperId]);

  useEffect(() => {
    const el = log.current;
    if (el && following.current) el.scrollTop = el.scrollHeight;
  });

  const send = useCallback(
    async (question: string, about: ChatContext | null, said = false) => {
      const text = question.trim();
      if (!text || reading.current) return;
      spoken.current = false;
      const controller = new AbortController();
      reading.current = controller;
      setProblem(null);
      setLive({ text: "", thinking: "" });
      following.current = true;
      setDraft("");
      setContext(null);
      let asked: string | null = null;
      let failed = false;
      let streaming = false;
      try {
        await api.ask(
          paperId,
          {
            question: text,
            spoken: said,
            chat_id: openId.current,
            context_kind: about?.kind ?? null,
            context: about?.text ?? null,
            image: about?.image ?? null,
          },
          (e) => {
            if (e.kind === "question" && e.message) {
              asked = e.message.id;
              if (about?.image) pictures.set(e.message.id, about.image);
            }
            if (e.kind === "error") failed = true;
            apply(e);
            const voice = useVoice.getState();
            const talking = voice.talking !== null;
            const aloud = said && (voice.speakSpoken || talking) && voiceNow.current;
            // A spoken question's answer is read as it is written, not once it is done.
            if (e.kind === "text" && aloud) {
              if (!streaming) voice.begin(writingId, paperId);
              streaming = true;
              voice.write(e.text ?? "");
            }
            if (e.kind !== "answer" || !e.message) return;
            if (streaming) {
              voice.close();
              voice.rename(writingId, e.message.id);
            } else if (aloud) voice.read(e.message.id, e.message.content, paperId);
            else if (talking) voice.listenAgain();
          },
          controller.signal,
        );
      } catch (e) {
        if (!controller.signal.aborted) {
          failed = true;
          setProblem(explain(e));
        }
      }
      if (failed) {
        if (streaming) useVoice.getState().stop();
        useVoice.getState().setTalking(null);
        setMessages((list) => (list ?? []).filter((m) => m.id !== asked));
        setDraft(text);
        setContext(about);
        spoken.current = said;
      }
      if (reading.current === controller) {
        reading.current = null;
        setLive(null);
      }
    },
    [paperId, apply, writingId],
  );

  const edits = useEdits(editsFor(paperId));
  const onMap = useMemo(() => new Set(edits.filter((e) => e.added).map((e) => e.node_id)), [edits]);
  const toggleMap = (answer: ChatMessage, question: ChatMessage | undefined) => {
    const nodeId = `yours-${answer.id}`;
    const store = useEdits.getState();
    if (onMap.has(nodeId)) {
      void store.reset(paperId, nodeId);
      return;
    }
    const asked = question?.role === "user" ? question.content.trim() : "";
    void store.add(paperId, nodeId, {
      label: (asked || "An answer from the chat").slice(0, 300),
      summary: noteText(
        answer.content,
        new Map((answer.citations ?? []).map((c) => [c.sentence_id, c])),
      ).slice(0, 8000),
      spans: (answer.citations ?? []).map((c) => ({
        quote: c.quote,
        page: c.page,
        sentence_ids: [c.sentence_id],
        bboxes: c.bboxes,
      })),
    });
    notify({
      text: "Added to the map.",
      action: { label: "Undo", run: () => void useEdits.getState().reset(paperId, nodeId) },
    });
  };

  /** Takes back a question and what followed, then asks `text` in its place with the same context. */
  const retake = async (question: ChatMessage, text: string) => {
    if (reading.current || !openId.current) return;
    const image = pictures.get(question.id);
    const about: ChatContext | null = question.context
      ? {
          kind: image ? "picture" : "selection",
          text: question.context,
          label: question.context,
          image,
        }
      : null;
    try {
      await api.rewindChat(paperId, openId.current, question.id);
    } catch (e) {
      setProblem(explain(e));
      return;
    }
    setMessages((list) => (list ?? []).slice(0, (list ?? []).indexOf(question)));
    void send(text, about);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on each new request from the PDF or the map
  useEffect(() => {
    if (pendingTick === undefined || !doc || !active) return;
    const p = useAsk.getState().take();
    if (!p) return;
    if (p.ask && !reading.current) {
      void send(p.ask, p.context);
    } else {
      setContext(p.context);
      // After the dock has brought the panel forward, which moves focus itself.
      requestAnimationFrame(() => input.current?.focus());
    }
  }, [pendingTick, doc, active]);

  if (!doc) return <PanelEmpty>You can ask about the paper once it has been read.</PanelEmpty>;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void send(draft, context, spoken.current);
  };

  return (
    <section aria-label="Ask about the paper" className="flex size-full flex-col bg-page">
      <PanelHeader className="gap-1 pr-1 pl-2">
        <div className="flex min-w-0 flex-1">
          <ChatList
            threads={threads}
            current={chatId}
            onPick={(id) => void open(id)}
            onOpen={() => void refreshThreads()}
            onRename={async (id, title) => {
              setThreads((list) => list?.map((t) => (t.id === id ? { ...t, title } : t)) ?? null);
              try {
                await api.renameChat(paperId, id, title);
              } catch (e) {
                setProblem(explain(e));
              }
              void refreshThreads();
            }}
          />
        </div>
        {deleting && chatId ? (
          <>
            <Button
              variant="danger"
              onClick={async () => {
                setDeleting(false);
                try {
                  await api.deleteChat(paperId, chatId);
                  const left = (threads ?? []).filter((t) => t.id !== chatId);
                  setThreads(left);
                  void open(left[0]?.id ?? null);
                } catch (e) {
                  setProblem(explain(e));
                }
              }}
            >
              Delete
            </Button>
            <Button variant="ghost" onClick={() => setDeleting(false)}>
              Keep
            </Button>
          </>
        ) : (
          <>
            <IconButton
              icon={SquarePen}
              label="New conversation"
              disabled={chatId === null}
              onClick={() => void open(null)}
            />
            {chatId && (
              <IconButton
                icon={Trash2}
                label="Delete this conversation"
                onClick={() => setDeleting(true)}
              />
            )}
          </>
        )}
      </PanelHeader>

      {/* The footer floats over the conversation, which fades out behind it down to the panel's edge. */}
      <div className="relative min-h-0 flex-1">
        <div
          ref={log}
          role="log"
          aria-label="Conversation"
          className="size-full overflow-y-auto px-4 pt-4"
          style={{ paddingBottom: footHeight + 48 }}
          onScroll={measure}
        >
          {messages?.length === 0 && !busy && (
            <Starters questions={suggested} onAsk={(q) => void send(q, null)} />
          )}
          {/* A comfortable line length however wide the panel is dragged. */}
          <div className={READING}>
            {messages?.map((m, i) =>
              m.role === "user" ? (
                <Question
                  key={m.id}
                  message={m}
                  image={pictures.get(m.id)}
                  onEdit={busy ? undefined : (text) => void retake(m, text)}
                />
              ) : (
                <Answer
                  key={m.id}
                  id={m.id}
                  latest={!busy && i === messages.length - 1}
                  onMap={onMap.has(`yours-${m.id}`)}
                  onToggleMap={
                    m.citations?.length || m.content.trim()
                      ? () => toggleMap(m, messages[i - 1])
                      : undefined
                  }
                  listen={voice}
                  paperId={paperId}
                  text={m.content}
                  saved={m.citations ?? []}
                  model={m.model ?? null}
                  thinking={m.thinking ?? null}
                  doc={doc}
                  onOpenSource={onOpenSource}
                  onRetry={
                    !busy && i === messages.length - 1 && messages[i - 1]?.role === "user"
                      ? () => {
                          const q = messages[i - 1];
                          if (q) void retake(q, q.content);
                        }
                      : undefined
                  }
                />
              ),
            )}
            {live?.sources?.length ? (
              <Likely sources={live.sources} onOpenSource={onOpenSource} />
            ) : null}
            {live &&
              (live.text || live.thinking ? (
                <Answer
                  paperId={paperId}
                  // A citation mark still being written would show as stray text.
                  text={live.text.replace(/\s*\[(?:s\d{0,4})?$/, "")}
                  thinking={live.thinking}
                  live
                  doc={doc}
                  onOpenSource={onOpenSource}
                />
              ) : (
                <Working label="Reading the paper" className="mb-5" />
              ))}
          </div>
        </div>
        {far && (
          <IconButton
            icon={ArrowDown}
            label="Go to the latest"
            className="absolute left-1/2 z-20 -translate-x-1/2 border border-line-strong bg-surface text-ink shadow-overlay backdrop-blur-sm hover:bg-active"
            style={{ bottom: footHeight + (readingHere ? 64 : 8) }}
            onClick={() =>
              log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "smooth" })
            }
          />
        )}
        {readingHere && (
          <SpeechControls
            className="absolute left-1/2 z-20 -translate-x-1/2 shadow-overlay"
            style={{ bottom: footHeight + 8 }}
          />
        )}

        <form
          ref={foot}
          onSubmit={submit}
          className="absolute inset-x-0 bottom-0 z-10 bg-linear-to-t from-page from-60% to-transparent px-3 pt-8 pb-3"
        >
          <div className={READING}>
            {problem && (
              <p role="alert" className="mb-2 text-caption text-ink">
                {problem}
              </p>
            )}
            {context && (
              <div className="mb-2 flex items-start gap-2 border-l-2 border-accent bg-surface py-1.5 pr-1 pl-2.5">
                {context.image && (
                  // biome-ignore lint/performance/noImgElement: a data URL made in the browser, which next/image cannot optimise
                  <img
                    src={context.image}
                    alt=""
                    className="max-h-16 max-w-24 shrink-0 rounded-xs border border-edge bg-white object-contain"
                  />
                )}
                <p className="fade-lines-2 min-w-0 flex-1 text-caption text-body">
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
            <Composer
              inputRef={input}
              value={draft}
              placeholder={
                context ? "What would you like to know about it?" : "Ask about the paper"
              }
              busy={busy}
              canStop={chatId !== null}
              onChange={(text) => {
                if (!text.trim()) spoken.current = false;
                setDraft(text);
              }}
              onSend={() => void send(draftNow.current, context, spoken.current)}
              talk
              onDictate={() => {
                spoken.current = true;
              }}
              onStop={() => chatId && void api.stopAnswer(paperId, chatId).catch(() => {})}
            />
            <div className="mt-1 flex">
              <ModelPicker />
            </div>
          </div>
        </form>
      </div>
    </section>
  );
}

/** Sentences that probably answer the question, shown at once while the model reads and writes. */
function Likely({
  sources,
  onOpenSource,
}: {
  sources: ChatCitation[];
  onOpenSource?: (spans: SourceSpan[]) => void;
}) {
  return (
    <section aria-label="Likely in the paper" className="mb-4">
      <h3 className="mb-1.5 font-mono text-caption text-muted uppercase">Likely in the paper</h3>
      <ul className="grid gap-1">
        {sources.map((c) => (
          <li key={c.sentence_id}>
            <button
              type="button"
              disabled={!onOpenSource}
              onClick={() =>
                onOpenSource?.([
                  { quote: c.quote, page: c.page, sentence_ids: [c.sentence_id], bboxes: c.bboxes },
                ])
              }
              className="flex w-full items-baseline gap-2 rounded-sm border-l-2 border-line-strong px-2.5 py-1 text-left text-ui text-body enabled:hover:border-accent enabled:hover:bg-hover enabled:hover:text-ink"
            >
              <span className="fade-lines-2 min-w-0 flex-1">{c.quote}</span>
              <span className="shrink-0 text-caption text-muted">p. {c.page}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The paper's own first questions, as cards in the middle of an empty conversation. */
function Starters({
  questions,
  onAsk,
}: {
  questions: string[] | null;
  onAsk: (question: string) => void;
}) {
  return (
    <div className="flex min-h-full flex-col items-center justify-center pb-6">
      <ul
        aria-label="Questions to start with"
        aria-busy={!questions}
        className="flex w-full max-w-sm flex-col gap-2"
      >
        {questions
          ? questions.map((q) => (
              <li key={q}>
                <button
                  type="button"
                  onClick={() => onAsk(q)}
                  className="group/card flex w-full items-center gap-3 rounded-lg border border-line bg-surface px-3.5 py-2.5 text-left text-ui text-body transition-colors hover:border-line-strong hover:bg-hover hover:text-ink"
                >
                  <MessageCircleQuestion
                    className="size-4 shrink-0 text-icon"
                    strokeWidth={1.75}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1">{q}</span>
                  <ArrowUpRight
                    className="size-4 shrink-0 text-icon opacity-0 transition-opacity group-hover/card:opacity-100 group-focus-visible/card:opacity-100"
                    strokeWidth={1.75}
                    aria-hidden
                  />
                </button>
              </li>
            ))
          : [0, 1, 2].map((n) => (
              <li key={n} className="h-11 animate-pulse rounded-lg border border-line bg-surface" />
            ))}
      </ul>
    </div>
  );
}

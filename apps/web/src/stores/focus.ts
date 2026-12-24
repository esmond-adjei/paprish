import { create } from "zustand";
import { type Chapter, type Pages, readPages } from "@/lib/reading";
import { useNotices } from "@/stores/notices";

export type Goal =
  | { kind: "section"; chapter: Chapter }
  | { kind: "pages" | "minutes" | "cards"; count: number };

export interface Session {
  paperId: string;
  goal: Goal;
  startedAt: number;
  /** Focused time before the last pause, and when the clock last started; null while paused. */
  kept: number;
  since: number | null;
  pages: Pages;
  cards: number;
}

export interface Thought {
  id: string;
  text: string;
  page: number | null;
}

type Phase = "idle" | "focus" | "break" | "done";

interface Saved {
  phase: Phase;
  session: Session | null;
  breakEnds: number;
  thoughts: Record<string, Thought[]>;
}

interface FocusState extends Saved {
  restore: () => void;
  start: (paperId: string, goal: Goal) => void;
  change: (goal: Goal) => void;
  pause: () => void;
  resume: () => void;
  finish: () => void;
  rest: () => void;
  /** Back to plain reading. */
  clear: () => void;
  /** Called often while a session runs; one that comes far too late pauses it from the last. */
  beat: () => void;
  read: (paperId: string, page: number, seconds: number) => void;
  answered: (paperId: string) => void;
  park: (paperId: string, text: string, page: number | null) => void;
  drop: (paperId: string, id?: string) => void;
}

const KEY = "paprish.focus";
export const BREAK_MS = 5 * 60_000;
// Timers in a hidden window still run once a minute, so a longer silence is the computer asleep.
const ASLEEP_MS = 5 * 60_000;
const IDLE: Saved = { phase: "idle", session: null, breakEnds: 0, thoughts: {} };

export const elapsed = (s: Session, now = Date.now()) =>
  s.kept + (s.since === null ? 0 : Math.max(0, now - s.since));

/** How much of the goal is done, from 0 to 1. Reaching it never ends the session. */
export function progress(s: Session, now = Date.now()): number {
  const { goal } = s;
  const read = readPages(s.pages);
  if (goal.kind === "section") {
    const { from, to } = goal.chapter;
    return read.filter((p) => from <= p && p <= to).length / (to - from + 1);
  }
  const done = { pages: read.length, minutes: elapsed(s, now) / 60_000, cards: s.cards };
  return Math.min(1, done[goal.kind] / goal.count);
}

export function goalName(goal: Goal): string {
  if (goal.kind === "section") return `Finish ${goal.chapter.title}`;
  const one = { pages: "page", minutes: "minute", cards: "card" }[goal.kind];
  return `${goal.count} ${goal.count === 1 ? one : goal.kind}`;
}

/** A focus session, its break and the thoughts parked on the way; kept across reloads. */
export const useFocus = create<FocusState>()((set, get) => {
  const put = (next: Partial<Saved>) => {
    set(next);
    const { phase, session, breakEnds, thoughts } = get();
    localStorage.setItem(KEY, JSON.stringify({ phase, session, breakEnds, thoughts }));
    useNotices.getState().hold(phase === "focus");
    document.documentElement.toggleAttribute("data-focusing", phase === "focus");
  };
  let awake = 0;
  const running = (paperId: string) => {
    const { phase, session } = get();
    return phase === "focus" && session?.paperId === paperId && session.since !== null
      ? session
      : null;
  };
  return {
    ...IDLE,
    restore: () => {
      try {
        const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Saved | null;
        if (!saved) return;
        // Time with the window closed is not focus, so a session comes back paused.
        const session = saved.session && { ...saved.session, since: null };
        put({ ...IDLE, ...saved, session });
      } catch {}
    },
    start: (paperId, goal) =>
      put({
        phase: "focus",
        session: {
          paperId,
          goal,
          startedAt: Date.now(),
          kept: 0,
          since: Date.now(),
          pages: {},
          cards: 0,
        },
      }),
    change: (goal) => {
      const { session } = get();
      if (session) put({ session: { ...session, goal } });
    },
    pause: () => {
      const { session } = get();
      if (session) put({ session: { ...session, kept: elapsed(session), since: null } });
    },
    resume: () => {
      const { session } = get();
      if (session) put({ session: { ...session, since: Date.now() } });
    },
    finish: () => {
      const { session } = get();
      if (session)
        put({ phase: "done", session: { ...session, kept: elapsed(session), since: null } });
    },
    rest: () => put({ phase: "break", breakEnds: Date.now() + BREAK_MS }),
    clear: () => put({ phase: "idle", session: null }),
    beat: () => {
      const { session } = get();
      const now = Date.now();
      const since = session?.since;
      if (session && since != null) {
        const last = Math.max(awake, since);
        if (now - last > ASLEEP_MS)
          put({ session: { ...session, kept: elapsed(session, last), since: null } });
      }
      awake = now;
    },
    read: (paperId, page, seconds) => {
      get().beat();
      const session = running(paperId);
      if (!session) return;
      const pages = { ...session.pages, [page]: (session.pages[page] ?? 0) + seconds };
      put({ session: { ...session, kept: elapsed(session), since: Date.now(), pages } });
    },
    answered: (paperId) => {
      const session = running(paperId);
      if (session) put({ session: { ...session, cards: session.cards + 1 } });
    },
    park: (paperId, text, page) => {
      const { thoughts } = get();
      const thought = { id: crypto.randomUUID(), text, page };
      put({ thoughts: { ...thoughts, [paperId]: [...(thoughts[paperId] ?? []), thought] } });
    },
    drop: (paperId, id) => {
      const { thoughts } = get();
      const left = id ? (thoughts[paperId] ?? []).filter((t) => t.id !== id) : [];
      put({ thoughts: { ...thoughts, [paperId]: left } });
    },
  };
});

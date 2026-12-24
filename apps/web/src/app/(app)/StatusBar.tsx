"use client";

import { PenLine } from "lucide-react";
import { useEffect, useState } from "react";
import { useCards } from "@/stores/cards";
import { useFocus } from "@/stores/focus";
import { useReading } from "@/stores/reading";
import type { PaperRecord } from "@/types/library";
import { BreakClock, BreakPrompt } from "./bar/Break";
import { CardRound, WriteCards } from "./bar/CardRound";
import {
  AfterSession,
  AgainButton,
  Candle,
  Receipt,
  SessionControls,
  SessionElsewhere,
  SessionGoal,
  StartFocus,
} from "./bar/Focus";
import { Jobs } from "./bar/Jobs";
import { BarButton, ICON } from "./bar/parts";
import { ReadingTime } from "./bar/ReadingTime";
import { Spine } from "./bar/Spine";
import { ThoughtInput } from "./bar/Thoughts";
import { usePlace } from "./bar/usePlace";

const PARK_KEY = "n";
const LEFT = "flex h-full min-w-0 flex-1 basis-0 items-center gap-0.5";
// Clipped, so a long job never runs under the page strip; the margin leaves room for focus rings.
const BESIDE_STRIP = `${LEFT} overflow-clip [overflow-clip-margin:2px]`;
const RIGHT = "flex h-full min-w-max flex-1 basis-0 items-center justify-end gap-0.5";

interface StatusBarProps {
  papers: PaperRecord[] | null;
  /** The paper on screen, if any. */
  current: string | null;
  onOpen: (paperId: string) => void;
}

/** One narrow line along the bottom of the window: work under way, and the reading tools on a paper. */
export function StatusBar({ papers, current, onOpen }: StatusBarProps) {
  const phase = useFocus((s) => s.phase);
  const session = useFocus((s) => s.session);
  const on = useReading((s) => s.on);
  const paper = papers?.find((p) => p.id === current);
  const count = papers?.length ?? 0;

  // Keeps the time up to the moment the window closes.
  useEffect(() => {
    const leave = () => {
      const { phase, session, pause } = useFocus.getState();
      if (phase === "focus" && session?.since !== null) pause();
    };
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, []);

  const running = phase === "focus" && session !== null && session.since !== null;
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => useFocus.getState().beat(), 10_000);
    return () => window.clearInterval(timer);
  }, [running]);

  return (
    <section
      aria-label="Status bar"
      className="@container relative z-(--layer-bar) h-6 shrink-0 border-t border-line bg-subtle text-caption text-muted"
    >
      {on && phase === "focus" && session && <Candle session={session} />}
      <div className="flex h-full items-center gap-2 px-2 whitespace-nowrap">
        {on && paper?.has_pdf ? (
          <PaperTools key={paper.id} paper={paper} papers={papers} onOpen={onOpen} />
        ) : (
          <>
            <div className={LEFT}>
              {paper && <CardTools paper={paper} />}
              <div role="status" className="flex h-full min-w-0 items-center">
                <Jobs papers={papers} onOpen={onOpen} />
              </div>
            </div>
            {on && phase === "focus" && session && (
              <SessionElsewhere session={session} onOpen={onOpen} />
            )}
            {count > 0 && (
              <span className="shrink-0 tabular-nums">
                {count} {count === 1 ? "paper" : "papers"}
              </span>
            )}
          </>
        )}
      </div>
    </section>
  );
}

const CardTools = ({ paper }: { paper: PaperRecord }) => (
  <>
    <CardRound paper={paper} />
    <WriteCards paper={paper} />
  </>
);

function PaperTools({
  paper,
  papers,
  onOpen,
}: {
  paper: PaperRecord;
  papers: PaperRecord[] | null;
  onOpen: (paperId: string) => void;
}) {
  const { id } = paper;
  const place = usePlace(paper);
  const phase = useFocus((s) => s.phase);
  const session = useFocus((s) => s.session);
  const cards = useCards((s) => Boolean(s.rounds[id] && s.decks[id]));
  const [typing, setTyping] = useState<"thought" | "recall" | null>(null);
  const mine = session?.paperId === id ? session : null;
  const state = mine ? phase : "idle";
  const elsewhere = !mine && phase === "focus" ? session : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== PARK_KEY || e.ctrlKey || e.metaKey || e.altKey) return;
      const at = e.target instanceof HTMLElement ? e.target : null;
      const writing = at?.isContentEditable || at?.closest("input, textarea, select, dialog");
      if (e.defaultPrevented || writing) return;
      e.preventDefault();
      setTyping("thought");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const pen = (
    <BarButton
      label="Save a thought"
      shortcut={PARK_KEY.toUpperCase()}
      className="@max-[420px]:hidden"
      onClick={() => setTyping("thought")}
    >
      <PenLine className={ICON} strokeWidth={1.75} aria-hidden />
    </BarButton>
  );
  const spine = <Spine paperId={id} place={place} session={state === "focus" ? mine : null} />;

  return (
    <>
      {typing && (
        <ThoughtInput
          prompt={typing === "recall" ? "What was the main idea?" : "Save a thought"}
          onKeep={(text) => useFocus.getState().park(id, text, place.page)}
          onClose={() => setTyping(null)}
        />
      )}
      {/* Hidden rather than removed, so a break keeps its place while a thought is typed. */}
      <div className={typing ? "hidden" : "contents"}>
        <div className={BESIDE_STRIP}>
          {state === "focus" && mine && <SessionGoal session={mine} place={place} />}
          {state === "break" && <BreakClock />}
          {state === "done" && mine && <Receipt session={mine} />}
          <CardTools paper={paper} />
          <div role="status" className="flex h-full min-w-0 items-center">
            <Jobs
              papers={papers}
              onOpen={onOpen}
              room={state !== "idle" || cards ? "count" : "shared"}
            />
          </div>
        </div>
        {state === "break" ? (
          <BreakPrompt paperId={id} onRecall={() => setTyping("recall")} />
        ) : (
          spine
        )}
        <div className={RIGHT}>
          {state === "idle" && (
            <>
              {pen}
              <ReadingTime paperId={id} place={place} />
              {elsewhere ? (
                <SessionElsewhere session={elsewhere} onOpen={onOpen} />
              ) : (
                <StartFocus paperId={id} place={place} />
              )}
            </>
          )}
          {state === "focus" && mine && (
            <>
              {pen}
              <SessionControls session={mine} />
            </>
          )}
          {state === "break" && mine && (
            <>
              <AgainButton session={mine} place={place} />
              <BarButton label="Back to reading" onClick={() => useFocus.getState().clear()}>
                Skip
              </BarButton>
            </>
          )}
          {state === "done" && mine && <AfterSession session={mine} place={place} />}
        </div>
      </div>
    </>
  );
}

"use client";

import { Check, CircleCheck, Coffee, Focus, Pause, Play, Square, X } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { clock, minutes, readPages } from "@/lib/reading";
import { useAnnotationList } from "@/stores/annotations";
import { elapsed, type Goal, goalName, progress, type Session, useFocus } from "@/stores/focus";
import { BarButton, BarPopover, Facts, ICON, useNow } from "./parts";
import { Thoughts, useThoughts } from "./Thoughts";
import type { Place } from "./usePlace";

/** Goals this paper can offer from the page the reader is on. */
export function goalsFor(place: Place): Goal[] {
  const goals: Goal[] = [];
  const { chapter, page, end } = place;
  if (chapter) goals.push({ kind: "section", chapter: { ...chapter, from: page } });
  const ahead = Math.min(5, end - page + 1);
  if (ahead > 1) goals.push({ kind: "pages", count: ahead });
  goals.push({ kind: "minutes", count: 25 }, { kind: "cards", count: 10 });
  return goals;
}

function GoalPicker({
  goals,
  chosen,
  onPick,
}: {
  goals: Goal[];
  chosen: Goal["kind"] | undefined;
  onPick: (goal: Goal) => void;
}) {
  return (
    <fieldset className="grid gap-0.5">
      <legend className="mb-1 text-muted">Focus on</legend>
      {goals.map((g) => (
        <label
          key={g.kind}
          className="flex min-h-control cursor-pointer items-center gap-2 rounded-sm px-2 text-ink hover:bg-hover has-checked:bg-selected has-focus-visible:outline-2 has-focus-visible:outline-accent"
        >
          <input
            type="radio"
            name="focus-goal"
            className="sr-only"
            checked={g.kind === chosen}
            onChange={() => onPick(g)}
          />
          <span className="min-w-0 flex-1 fade-end">{goalName(g)}</span>
          {g.kind === chosen && (
            <Check className={`${ICON} text-accent`} strokeWidth={2} aria-hidden />
          )}
        </label>
      ))}
    </fieldset>
  );
}

export function StartFocus({ paperId, place }: { paperId: string; place: Place }) {
  const panel = useRef<HTMLDivElement>(null);
  const goals = goalsFor(place);
  const [kind, setKind] = useState<Goal["kind"]>("section");
  const goal = goals.find((g) => g.kind === kind) ?? goals[0];
  return (
    <BarPopover
      label="Start a focus session"
      panel={panel}
      button={
        <>
          <Focus className={ICON} strokeWidth={1.75} aria-hidden />
          <span className="@max-[600px]:hidden">Focus</span>
        </>
      }
    >
      <GoalPicker goals={goals} chosen={goal?.kind} onPick={(g) => setKind(g.kind)} />
      <Button
        variant="primary"
        className="mt-3 w-full"
        onClick={() => {
          panel.current?.hidePopover();
          if (goal) useFocus.getState().start(paperId, goal);
        }}
      >
        Start
      </Button>
      <p className="mt-2 text-caption text-muted">
        Notices about other papers show after you finish.
      </p>
    </BarPopover>
  );
}

/** Burns down along the bar's top edge, over its border, as the goal gets nearer. */
export function Candle({ session }: { session: Session }) {
  const now = useNow(session.since !== null);
  const left = 1 - progress(session, now);
  return (
    <span
      aria-hidden
      data-testid="candle"
      className={`pointer-events-none absolute -top-px left-0 h-px bg-accent transition-[width,opacity] duration-1000 ease-linear ${
        session.since === null ? "opacity-40" : ""
      }`}
      style={{ width: `${left * 100}%` }}
    >
      {left > 0 && (
        <span className="absolute -top-px right-0 size-[3px] rounded-full bg-accent shadow-[0_0_6px_1px_var(--accent)]" />
      )}
    </span>
  );
}

function SessionClock({ session, className = "" }: { session: Session; className?: string }) {
  const now = useNow(session.since !== null);
  const spent = elapsed(session, now);
  const whole = session.goal.kind === "minutes" ? session.goal.count * 60_000 : null;
  const text =
    whole === null
      ? clock(spent)
      : spent > whole
        ? `+${clock(spent - whole)}`
        : clock(whole - spent);
  return (
    <span
      className={`tabular-nums ${session.since === null ? "opacity-50" : "text-ink"} ${className}`}
    >
      {text}
    </span>
  );
}

export function SessionGoal({ session, place }: { session: Session; place: Place }) {
  const now = useNow(session.since !== null);
  const done = progress(session, now) >= 1;
  const goals = goalsFor(place).map((g) => (g.kind === session.goal.kind ? session.goal : g));
  return (
    <BarPopover
      label="Change the goal"
      align="start"
      className="min-w-0 shrink! text-ink"
      button={
        <>
          {done ? (
            <CircleCheck className={`${ICON} text-accent`} strokeWidth={1.75} aria-hidden />
          ) : (
            <Focus className={`${ICON} text-accent`} strokeWidth={1.75} aria-hidden />
          )}
          <span className="min-w-0 fade-end @max-[600px]:hidden">
            {done ? "Goal reached, stop when you like" : goalName(session.goal)}
          </span>
        </>
      }
    >
      <GoalPicker
        goals={goals}
        chosen={session.goal.kind}
        onPick={(g) => useFocus.getState().change(g)}
      />
      <Thoughts paperId={session.paperId} />
    </BarPopover>
  );
}

export function SessionControls({ session }: { session: Session }) {
  const { pause, resume, finish } = useFocus.getState();
  const paused = session.since === null;
  const Icon = paused ? Play : Pause;
  return (
    <>
      <SessionClock session={session} className="px-1" />
      <BarButton label={paused ? "Resume" : "Pause"} onClick={paused ? resume : pause}>
        <Icon className={ICON} strokeWidth={1.75} aria-hidden />
      </BarButton>
      <BarButton label="Finish the session" onClick={finish}>
        <Square className={ICON} strokeWidth={1.75} aria-hidden />
      </BarButton>
    </>
  );
}

/** A session on another paper, one click from its page. */
export function SessionElsewhere({
  session,
  onOpen,
}: {
  session: Session;
  onOpen: (paperId: string) => void;
}) {
  return (
    <BarButton label="Back to your focus session" onClick={() => onOpen(session.paperId)}>
      <Focus className={`${ICON} text-accent`} strokeWidth={1.75} aria-hidden />
      <SessionClock session={session} />
    </BarButton>
  );
}

const range = (pages: number[]) => {
  const [first, last] = [pages[0], pages.at(-1)];
  if (first === undefined || last === undefined) return null;
  return last - first + 1 === pages.length && pages.length > 1
    ? `${first} to ${last}`
    : pages.join(", ");
};

export function Receipt({ session }: { session: Session }) {
  const pages = readPages(session.pages);
  const marks = useAnnotationList(session.paperId).filter(
    (a) => Date.parse(a.created_at) >= session.startedAt,
  ).length;
  const parked = useThoughts(session.paperId).length;
  const spent = minutes(session.kept / 1000);
  const many = (n: number, one: string) => (n ? `${n} ${one}${n === 1 ? "" : "s"}` : null);
  const extras = [
    many(pages.length, "page"),
    many(marks, "highlight"),
    many(session.cards, "card"),
  ];
  return (
    <BarPopover
      label="What you did"
      align="start"
      button={
        <>
          <CircleCheck className={`${ICON} text-accent`} strokeWidth={1.75} aria-hidden />
          <span className="text-ink tabular-nums">{spent}</span>
          <span className="@max-[600px]:hidden">
            {extras.filter(Boolean).map((e) => `· ${e} `)}
          </span>
        </>
      }
    >
      <Facts
        rows={[
          ["Goal", progress(session) >= 1 ? "Reached" : "Part of the way"],
          ["Focused", spent],
          ["Pages", range(pages)],
          ["Highlights", marks ? String(marks) : null],
          ["Cards", session.cards ? String(session.cards) : null],
          ["Thoughts saved", parked ? String(parked) : null],
        ]}
      />
      <Thoughts paperId={session.paperId} />
    </BarPopover>
  );
}

export function AgainButton({ session, place }: { session: Session; place: Place }) {
  const goals = goalsFor(place);
  const goal = goals.find((g) => g.kind === session.goal.kind) ?? goals[0];
  return (
    <BarButton
      label="Start another session"
      className="text-accent hover:text-accent"
      onClick={() => goal && useFocus.getState().start(session.paperId, goal)}
    >
      <Focus className={ICON} strokeWidth={1.75} aria-hidden />
      <span className="@max-[600px]:hidden">Go again</span>
    </BarButton>
  );
}

export function AfterSession({ session, place }: { session: Session; place: Place }) {
  const { rest, clear } = useFocus.getState();
  return (
    <>
      <BarButton label="Take a five-minute break" onClick={rest}>
        <Coffee className={ICON} strokeWidth={1.75} aria-hidden />
        <span className="@max-[600px]:hidden">Break</span>
      </BarButton>
      <AgainButton session={session} place={place} />
      <BarButton label="Back to reading" onClick={clear}>
        <X className={ICON} strokeWidth={1.75} aria-hidden />
      </BarButton>
    </>
  );
}

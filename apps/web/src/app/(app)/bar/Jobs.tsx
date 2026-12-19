"use client";

import { CircleCheck, Languages } from "lucide-react";
import { type CSSProperties, useId } from "react";
import { useShallow } from "zustand/react/shallow";
import { Spinner } from "@/components/ui/Loading";
import { isWaiting, STAGE, stageOf } from "@/features/library/Progress";
import { workPercent } from "@/features/library/parts";
import { useLens } from "@/features/map/lens/store";
import { isBusy } from "@/lib/api";
import { useCards } from "@/stores/cards";
import type { PaperRecord } from "@/types/library";

interface Job {
  key: string;
  what: string;
  title: string;
  percent?: number;
  paperId: string;
}

function jobs(papers: PaperRecord[], rewording: string[], writing: string[]): Job[] {
  const title = (id: string) => papers.find((p) => p.id === id)?.title ?? "A paper";
  return [
    // Papers being worked on come before those waiting their turn.
    ...papers
      .filter(isBusy)
      .toSorted((a, b) => Number(isWaiting(a)) - Number(isWaiting(b)))
      .map((p) => ({
        key: p.id,
        what: stageOf(p),
        title: p.title,
        percent: isWaiting(p) ? undefined : workPercent(p),
        paperId: p.id,
      })),
    ...rewording.map((key) => {
      const paperId = key.split("@")[0] ?? "";
      return { key, what: "Rewording the map", title: title(paperId), paperId };
    }),
    ...writing.map((id) => ({
      key: `cards:${id}`,
      what: "Setting questions",
      title: title(id),
      paperId: id,
    })),
  ];
}

function Meter({ percent }: { percent: number }) {
  return (
    <span aria-hidden className="relative h-1 w-16 shrink-0 overflow-hidden rounded-full bg-hover">
      <span
        className="progress-live absolute inset-y-0 left-0 rounded-full bg-accent transition-[width] duration-300"
        style={{ width: `${Math.max(4, percent)}%` }}
      />
    </span>
  );
}

const JobIcon = ({ job }: { job: Job }) =>
  job.what === "Rewording the map" ? (
    <Languages className="size-3.5 shrink-0 text-icon" strokeWidth={1.75} aria-hidden />
  ) : (
    <Spinner />
  );

function JobLine({
  job,
  onOpen,
  wide = false,
}: {
  job: Job;
  onOpen: (id: string) => void;
  /** Fills its row, as in the list of every job. */
  wide?: boolean;
}) {
  // Most listed jobs are maps, so only the other kinds are named.
  const unsaid = wide && job.what === STAGE.extracting;
  const pct = job.percent === undefined ? null : Math.round(job.percent);
  return (
    <button
      type="button"
      title={`Open ${job.title}`}
      className={`flex h-full min-w-0 items-center gap-2 rounded-sm px-1.5 text-left hover:bg-hover hover:text-ink ${wide ? "w-full" : ""}`}
      onClick={() => onOpen(job.paperId)}
    >
      <JobIcon job={job} />
      <span className={unsaid ? "sr-only" : "shrink-0 text-ink"}>{job.what}</span>
      <span
        className={`min-w-0 fade-end whitespace-nowrap ${wide ? "flex-1" : ""} ${unsaid ? "text-ink" : ""}`}
      >
        {job.title}
      </span>
      {pct !== null && (
        <>
          <Meter percent={pct} />
          <span className="w-8 shrink-0 text-right tabular-nums">{pct}%</span>
        </>
      )}
    </button>
  );
}

/** The work still running: maps, downloads, rewordings. Compact leaves only a count, so it never interrupts. */
export function Jobs({
  papers,
  onOpen,
  compact = false,
}: {
  papers: PaperRecord[] | null;
  onOpen: (paperId: string) => void;
  compact?: boolean;
}) {
  const byMap = useLens((s) => s.byMap);
  const rewording = Object.entries(byMap)
    .filter(([, v]) => v === "making")
    .map(([k]) => k);
  const writing = useCards(useShallow((s) => Object.keys(s.writing).filter((id) => s.writing[id])));
  const running = jobs(papers ?? [], rewording, writing);
  const list = `status-jobs-${useId().replace(/:/g, "")}`;
  const anchor = { "--anchor": `--${list}` } as CSSProperties;
  const [first, ...rest] = running;

  if (!first)
    return compact ? null : (
      <span className="flex items-center px-1.5" title="Nothing running">
        <CircleCheck className="size-3.5 text-success" strokeWidth={1.75} aria-hidden />
        {papers && <span className="sr-only">Nothing running</span>}
      </span>
    );
  return (
    <>
      {!compact && rest.length === 0 && <JobLine job={first} onOpen={onOpen} />}
      {(compact || rest.length > 0) && (
        <>
          <button
            type="button"
            popoverTarget={list}
            aria-haspopup="dialog"
            className="tooltip-anchor flex h-full shrink-0 items-center gap-1.5 rounded-sm px-1.5 text-ink hover:bg-hover"
            style={anchor}
          >
            {compact ? (
              <>
                <Spinner />
                <span className="sr-only">Work in progress:</span> {running.length}
              </>
            ) : (
              <>
                <JobIcon job={first} />
                {first.what}
                <span className="text-muted">+{rest.length} more</span>
              </>
            )}
          </button>
          <div
            id={list}
            popover="auto"
            role="dialog"
            aria-label="Work in progress"
            data-align="start"
            style={anchor}
            className="anchored w-96 rounded-md border border-line-strong bg-surface p-1 text-caption text-muted"
          >
            <ul className="fade-edges-y grid max-h-[min(20rem,60vh)] overflow-y-auto overscroll-contain">
              {running.map((job) => (
                <li key={job.key} className="flex h-7 min-w-0">
                  <JobLine
                    wide
                    job={job}
                    onOpen={(id) => {
                      document.getElementById(list)?.hidePopover();
                      onOpen(id);
                    }}
                  />
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </>
  );
}

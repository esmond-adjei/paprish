"use client";

import { CircleCheck, Languages } from "lucide-react";
import { type CSSProperties, useId } from "react";
import { Spinner } from "@/components/ui/Loading";
import { STAGE } from "@/features/library/Progress";
import { workPercent } from "@/features/library/parts";
import { useLens } from "@/features/map/lens/store";
import { isBusy } from "@/lib/api";
import type { PaperRecord } from "@/types/library";

interface Job {
  key: string;
  what: string;
  title: string;
  percent?: number;
  paperId: string;
}

function jobs(papers: PaperRecord[], rewording: string[]): Job[] {
  const title = (id: string) => papers.find((p) => p.id === id)?.title ?? "A paper";
  return [
    ...papers.filter(isBusy).map((p) => ({
      key: p.id,
      what: STAGE[p.status] ?? "Working",
      title: p.title,
      percent: workPercent(p),
      paperId: p.id,
    })),
    ...rewording.map((key) => {
      const paperId = key.split("@")[0] ?? "";
      return { key, what: "Rewording the map", title: title(paperId), paperId };
    }),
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
  const pct = job.percent === undefined ? null : Math.round(job.percent);
  return (
    <button
      type="button"
      title={`Open ${job.title}`}
      className={`flex h-full min-w-0 items-center gap-2 rounded-sm px-1.5 text-left hover:bg-hover hover:text-ink ${wide ? "w-full" : ""}`}
      onClick={() => onOpen(job.paperId)}
    >
      {job.what === "Rewording the map" ? (
        <Languages className="size-3.5 shrink-0 text-icon" strokeWidth={1.75} aria-hidden />
      ) : (
        <Spinner className="size-3.5" />
      )}
      <span className="shrink-0 text-ink">{job.what}</span>
      <span className={`min-w-0 fade-end whitespace-nowrap ${wide ? "flex-1" : ""}`}>
        {job.title}
      </span>
      {pct !== null && (
        <>
          <Meter percent={pct} />
          <span className="w-8 shrink-0 text-right font-mono tabular-nums">{pct}%</span>
        </>
      )}
    </button>
  );
}

/** A narrow bar along the bottom of the window with the work still running: maps, downloads, rewordings. */
export function StatusBar({
  papers,
  onOpen,
}: {
  papers: PaperRecord[] | null;
  onOpen: (paperId: string) => void;
}) {
  const byMap = useLens((s) => s.byMap);
  const rewording = Object.entries(byMap)
    .filter(([, v]) => v === "making")
    .map(([k]) => k);
  const running = jobs(papers ?? [], rewording);
  const list = `status-jobs-${useId().replace(/:/g, "")}`;
  const anchor = { "--anchor": `--${list}` } as CSSProperties;
  const [first, ...rest] = running;
  const count = papers?.length ?? 0;

  return (
    <section
      aria-label="Status bar"
      className="relative z-(--layer-bar) flex h-6 shrink-0 items-center gap-2 border-t border-line bg-subtle px-2 text-caption text-muted"
    >
      <div role="status" className="flex h-full min-w-0 flex-1 items-center gap-1 py-0.5">
        {first ? (
          <>
            <JobLine job={first} onOpen={onOpen} />
            {rest.length > 0 && (
              <>
                <button
                  type="button"
                  popoverTarget={list}
                  aria-haspopup="dialog"
                  className="tooltip-anchor h-full shrink-0 rounded-sm px-1.5 text-ink hover:bg-hover"
                  style={anchor}
                >
                  +{rest.length} more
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
                  <ul className="grid">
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
        ) : (
          <span className="flex items-center px-1.5" title="Nothing running">
            <CircleCheck className="size-3.5 text-success" strokeWidth={1.75} aria-hidden />
            {papers && <span className="sr-only">Nothing running</span>}
          </span>
        )}
      </div>
      {count > 0 && (
        <span className="shrink-0 tabular-nums">
          {count} {count === 1 ? "paper" : "papers"}
        </span>
      )}
    </section>
  );
}

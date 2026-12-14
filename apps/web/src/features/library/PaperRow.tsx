"use client";

import { FolderInput, Map as MapIcon, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { Menu, menuDanger } from "@/components/Menu";
import { Skeleton } from "@/components/ui/Loading";
import { Stop } from "@/components/ui/Stop";
import { isBusy } from "@/lib/api";
import { paperMeta } from "@/lib/describe";
import { type ReadTo, useReadTo } from "@/lib/readTo";
import type { PaperRecord } from "@/types/library";
import { PAPER_DRAG } from "./folders";
import { Progress } from "./Progress";
import { isReading, MapBadge, MapReady, mapBadge, Pick } from "./parts";
import type { PaperActions } from "./usePaperActions";

export function PaperRow({
  paper,
  actions,
  chosen,
  selecting,
  onChoose,
  selected,
  onSelect,
  onOpen,
}: {
  paper: PaperRecord;
  actions: PaperActions;
  chosen: boolean;
  selecting: boolean;
  onChoose: () => void;
  selected: boolean;
  onSelect: () => void;
  onOpen: () => void;
}) {
  const reading = isReading(paper);
  const read = useReadTo(paper.id, paper.page_count);
  const meta = [
    paperMeta(paper),
    paper.page_count ? `${paper.page_count} ${paper.page_count === 1 ? "page" : "pages"}` : null,
    paper.collections?.length ? paper.collections.join(", ") : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the title button carries the keyboard path
    <li
      data-on={selected || undefined}
      data-presence="open"
      className="group flex items-start gap-2 border-b border-line px-2 py-3 hover:bg-hover data-on:bg-selected"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(PAPER_DRAG, paper.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      onClick={(e) => {
        if (!(e.target as Element).closest("label, [aria-expanded]")) onSelect();
      }}
      onDoubleClick={onOpen}
    >
      <Pick paper={paper} selecting={selecting} checked={chosen} onChange={onChoose} />
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onKeyDown={(e) => e.key === "Enter" && onOpen()}
          className={`block w-full fade-end text-left text-reading font-medium ${reading ? "text-muted" : "text-ink"}`}
          title={paper.title}
        >
          {paper.title}
        </button>
        {reading && !meta ? (
          <Skeleton className="mt-1.5 h-3 w-40" />
        ) : (
          meta && (
            <p className="flex items-center gap-2 text-caption text-muted">
              <span className="fade-end">{meta}</span>
              {read && <ReadBar read={read} />}
              <MapReady paper={paper} />
            </p>
          )
        )}
        {isBusy(paper) && !reading && (
          <div className="mt-2.5 max-w-md">
            <Progress paper={paper} />
          </div>
        )}
        {paper.status === "failed" && (
          <p className="mt-1.5 text-caption text-ink">
            {paper.error === "Stopped" ? "Stopped." : `Could not finish: ${paper.error}`}{" "}
            <button
              type="button"
              className="text-accent underline underline-offset-2"
              onClick={() => actions.retry(paper)}
            >
              Try again
            </button>
          </p>
        )}
      </div>
      {mapBadge(paper)?.[1] !== "Map ready" && (
        <span className="pt-0.5">
          <MapBadge paper={paper} />
        </span>
      )}
      <Menu
        label={`Actions for ${paper.title}`}
        size="sm"
        className="opacity-0 group-hover:opacity-100 group-data-on:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
      >
        {(item) => <PaperMenuItems paper={paper} actions={actions} item={item} />}
      </Menu>
    </li>
  );
}

/** `inPane` leaves out what the details pane already offers on its face: renaming and the first map. */
export function PaperMenuItems({
  paper,
  actions,
  item,
  inPane = false,
}: {
  paper: PaperRecord;
  actions: PaperActions;
  item: string;
  inPane?: boolean;
}) {
  const icon = "size-4 text-icon";
  return (
    <>
      {!inPane && (
        <button type="button" className={item} onClick={() => actions.rename(paper)}>
          <Pencil className={icon} /> Rename
        </button>
      )}
      <button type="button" className={item} onClick={() => actions.move(paper)}>
        <FolderInput className={icon} /> Move to folder
      </button>
      {paper.job_id ? (
        <button type="button" className={item} onClick={() => actions.stop(paper)}>
          <Stop className={icon} /> Stop
        </button>
      ) : paper.source === "sample" || !paper.has_document ? null : paper.graph_version ? (
        <button type="button" className={item} onClick={() => actions.build(paper)}>
          <RefreshCw className={icon} /> Build a new map
        </button>
      ) : (
        !inPane && (
          <button type="button" className={item} onClick={() => actions.build(paper)}>
            <MapIcon className={icon} /> Build the map
          </button>
        )
      )}
      <button type="button" className={menuDanger(item)} onClick={() => actions.remove(paper)}>
        <Trash2 className={icon} /> Delete
      </button>
    </>
  );
}

/** `fill` lets the bar shrink to fit a narrow cell, keeping the page number whole. */
export function ReadBar({ read, fill = false }: { read: ReadTo; fill?: boolean }) {
  const done = read.page >= read.of;
  const label = done ? "Read to the end" : `Read to page ${read.page} of ${read.of}`;
  return (
    <span
      className={`flex items-center gap-1.5 ${fill ? "w-full min-w-0" : "shrink-0"}`}
      title={label}
    >
      <span
        role="progressbar"
        aria-label={label}
        aria-valuemin={1}
        aria-valuemax={read.of}
        aria-valuenow={read.page}
        className={`block h-1 overflow-hidden rounded-full bg-line ${fill ? "max-w-10 min-w-2 flex-1" : "w-10"}`}
      >
        <span
          className="block h-full rounded-full bg-accent"
          style={{ width: `${Math.round((read.page / read.of) * 100)}%` }}
        />
      </span>
      <span className="shrink-0 font-mono whitespace-nowrap tabular-nums">
        {done ? "read" : `p. ${read.page}`}
      </span>
    </span>
  );
}

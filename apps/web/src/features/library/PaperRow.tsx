"use client";

import { FolderInput, Map as MapIcon, Pencil, RefreshCw, Square, Trash2 } from "lucide-react";
import Link from "next/link";
import { Menu } from "@/components/Menu";
import { isBusy, needsMap } from "@/lib/api";
import { paperMeta } from "@/lib/describe";
import type { PaperRecord } from "@/types/library";
import { PAPER_DRAG } from "./folders";
import { Progress } from "./Progress";
import type { PaperActions } from "./usePaperActions";

export function PaperRow({
  paper,
  actions,
  chosen,
  onChoose,
}: {
  paper: PaperRecord;
  actions: PaperActions;
  chosen: boolean;
  onChoose?: () => void;
}) {
  const meta = [
    paperMeta(paper),
    paper.page_count ? `${paper.page_count} ${paper.page_count === 1 ? "page" : "pages"}` : null,
    paper.collections?.length ? paper.collections.join(", ") : null,
    needsMap(paper) ? "No map yet" : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li
      className="flex items-start gap-3 py-4"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(PAPER_DRAG, paper.id);
        e.dataTransfer.effectAllowed = "move";
      }}
    >
      <span className="grid h-6 w-5 shrink-0 place-items-center">
        {onChoose && (
          <input
            type="checkbox"
            className="size-4 accent-[var(--accent)]"
            checked={chosen}
            onChange={onChoose}
            aria-label={`Choose ${paper.title} for a map`}
          />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <Link
          href={`/p/${paper.id}`}
          className="block truncate text-[16px] font-medium text-ink no-underline hover:text-accent"
          title={paper.title}
        >
          {paper.title}
        </Link>
        {meta && <p className="truncate text-[13px] text-muted">{meta}</p>}
        {isBusy(paper) && (
          <div className="mt-2.5 max-w-md">
            <Progress paper={paper} />
          </div>
        )}
        {paper.status === "failed" && (
          <p className="mt-1.5 text-[13px] text-ink">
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
      <Menu label={`Actions for ${paper.title}`}>
        {(item) => <PaperMenuItems paper={paper} actions={actions} item={item} />}
      </Menu>
    </li>
  );
}

export function PaperMenuItems({
  paper,
  actions,
  item,
}: {
  paper: PaperRecord;
  actions: PaperActions;
  item: string;
}) {
  const icon = "size-4 text-icon";
  return (
    <>
      <button type="button" className={item} onClick={() => actions.rename(paper)}>
        <Pencil className={icon} /> Rename
      </button>
      <button type="button" className={item} onClick={() => actions.move(paper)}>
        <FolderInput className={icon} /> Move to folder
      </button>
      {paper.job_id ? (
        <button type="button" className={item} onClick={() => actions.stop(paper)}>
          <Square className={icon} /> Stop
        </button>
      ) : paper.source === "sample" || !paper.has_document ? null : paper.graph_version ? (
        <button type="button" className={item} onClick={() => actions.build(paper)}>
          <RefreshCw className={icon} /> Build a new map
        </button>
      ) : (
        <button type="button" className={item} onClick={() => actions.build(paper)}>
          <MapIcon className={icon} /> Build the map
        </button>
      )}
      <button type="button" className={item} onClick={() => actions.remove(paper)}>
        <Trash2 className={icon} /> Delete
      </button>
    </>
  );
}

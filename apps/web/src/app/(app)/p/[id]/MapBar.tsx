"use client";

import { Map as MapIcon } from "lucide-react";
import { buttonClass } from "@/components/ui/Button";
import { Progress } from "@/features/library/Progress";
import { isBusy, needsMap } from "@/lib/api";
import type { PaperRecord } from "@/types/library";

/** Progress of a rebuild, a failed one, and the choice of an earlier map; absent when there is nothing to say. */
export function MapBar({
  paper,
  version,
  onVersion,
}: {
  paper: PaperRecord;
  version: number | null;
  onVersion: (version: number | null) => void;
}) {
  const newest = paper.graph_version ?? 0;
  if (!newest || (newest < 2 && !isBusy(paper) && paper.status !== "failed")) return null;
  return (
    <div className="flex items-center gap-4 border-b border-line px-4 py-2 text-[13px] text-muted">
      {isBusy(paper) && (
        <div className="w-80">
          <Progress paper={paper} />
        </div>
      )}
      {paper.status === "failed" && <span>The new map could not be built. {paper.error}</span>}
      {newest > 1 && (
        <label className="ml-auto flex items-center gap-2">
          Map version
          <select
            className="h-7 border border-line bg-surface px-1.5 text-ink"
            value={version ?? newest}
            onChange={(e) => {
              const v = Number(e.target.value);
              onVersion(v === newest ? null : v);
            }}
          >
            {Array.from({ length: newest }, (_, i) => newest - i).map((v) => (
              <option key={v} value={v}>
                {v === newest ? `${v}, newest` : v}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

export const MAPPING: ReadonlySet<PaperRecord["status"]> = new Set(["extracting", "verifying"]);

export function Waiting({
  paper,
  onRetry,
  onBuild,
}: {
  paper: PaperRecord;
  onRetry: () => void;
  onBuild?: () => void;
}) {
  if (onBuild && needsMap(paper))
    return (
      <div className="grid size-full place-items-center px-8" data-testid="no-map">
        <div className="max-w-sm text-[14px] text-body">
          <p className="text-[15px] text-ink">No map yet</p>
          <p className="mt-2">
            The model reads the paper and maps its claims, methods, results and limits, each tied to
            the sentences it comes from. With a local model this takes several minutes.
          </p>
          <p className="mt-2 text-muted">
            Reading, highlights, notes, citations and key terms work without it.
          </p>
          <button type="button" className={`${buttonClass("primary")} mt-4`} onClick={onBuild}>
            <MapIcon className="size-4" strokeWidth={1.75} />
            Build the map
          </button>
        </div>
      </div>
    );
  return (
    <div className="grid size-full place-items-center px-8" data-testid="waiting">
      {paper.status === "failed" ? (
        <div className="max-w-sm text-center text-[14px] text-body">
          <p>
            {paper.error === "Stopped"
              ? "Getting the paper ready was stopped."
              : paper.has_document
                ? `The map could not be built. ${paper.error ?? ""}`
                : `The paper could not be read. ${paper.error ?? ""}`}
          </p>
          <button type="button" className={`${buttonClass()} mt-4`} onClick={onRetry}>
            Try again
          </button>
        </div>
      ) : (
        <div className="w-full max-w-sm">
          <p className="mb-3 text-[15px] text-ink">
            {MAPPING.has(paper.status) ? "The map is being built" : "Getting the paper ready"}
          </p>
          <Progress paper={paper} />
          {paper.has_pdf && MAPPING.has(paper.status) && (
            <p className="mt-4 text-[13px] text-muted">
              This can take several minutes. You can read and highlight the PDF now.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

"use client";

import { Map as MapIcon } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Progress } from "@/features/library/Progress";
import { isBusy, needsMap } from "@/lib/api";
import type { PaperRecord } from "@/types/library";

/** Progress of a rebuild, a failed one, and the choice of an earlier map; absent when there is nothing to say. */
export function MapBar({
  paper,
  version,
  onVersion,
  draft = false,
}: {
  paper: PaperRecord;
  version: number | null;
  onVersion: (version: number | null) => void;
  /** The map shown is readable but not yet checked against the paper. */
  draft?: boolean;
}) {
  const newest = paper.graph_version ?? 0;
  if (!newest || (newest < 2 && !isBusy(paper) && paper.status !== "failed")) return null;
  return (
    <div className="flex items-center gap-4 border-b border-line px-4 py-2 text-caption text-muted">
      {isBusy(paper) && (
        <div className="w-80 shrink-0">
          <Progress paper={paper} />
        </div>
      )}
      {isBusy(paper) && draft && (
        <span data-testid="draft-note" className="min-w-0">
          You can read your map now. The checks against the paper, and the works it cites, fill in
          as they finish.
        </span>
      )}
      {paper.status === "failed" && <span>Your new map couldn't be built. {paper.error}</span>}
      {newest > 1 && (
        <label className="ml-auto flex items-center gap-2">
          Map version
          <select
            className="h-control-sm rounded-sm border border-edge bg-surface px-1.5 text-ink outline-none focus:border-accent"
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
      <div className="size-full" data-testid="no-map">
        <EmptyState
          icon={MapIcon}
          title="No map yet"
          action={
            <Button variant="primary" icon={MapIcon} onClick={onBuild}>
              Build the map
            </Button>
          }
        >
          See what the paper claims, how it got there and where it falls short, with each point tied
          to its sentences. With a local model, this takes several minutes.
        </EmptyState>
      </div>
    );
  return (
    <div className="grid size-full place-items-center px-8" data-testid="waiting">
      {paper.status === "failed" ? (
        <div className="max-w-sm text-center text-ui text-body">
          <p>
            {paper.error === "Stopped"
              ? "This paper isn't ready: the work on it was stopped."
              : paper.has_document
                ? `Your map couldn't be built. ${paper.error ?? ""}`
                : `This paper couldn't be read. ${paper.error ?? ""}`}
          </p>
          <Button className="mt-4" onClick={onRetry}>
            Try again
          </Button>
        </div>
      ) : (
        <div className="w-full max-w-sm">
          <p className="mb-3 text-reading text-ink">
            {MAPPING.has(paper.status) ? "Your map is being built" : "Getting your paper ready"}
          </p>
          <Progress paper={paper} />
          {paper.has_pdf && MAPPING.has(paper.status) && (
            <p className="mt-4 text-caption text-muted">
              This can take several minutes. You can read and highlight the PDF now.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

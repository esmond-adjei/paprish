"use client";

import { Network } from "lucide-react";
import { Badge, type Tone } from "@/components/ui/Badge";
import { Spinner } from "@/components/ui/Loading";
import { isBusy } from "@/lib/api";
import type { PaperRecord } from "@/types/library";
import { kindOf } from "./kinds";

/** Still being fetched or parsed, so its title and authors may change. */
export const isReading = (p: PaperRecord) => isBusy(p) && !p.has_document;

const mapping = (p: PaperRecord) => p.status === "extracting" || p.status === "verifying";

/** Where the map stage starts in the job's percent; a map built for a read paper counts from there. */
const MAP_FROM = 32;

/** How far the work has got: within the map stage once it is building, so a rebuild starts at 0. */
export function workPercent(p: PaperRecord): number {
  const pct = p.progress?.percent ?? 0;
  if (!mapping(p)) return pct;
  return Math.max(0, Math.min(100, ((pct - MAP_FROM) / (100 - MAP_FROM)) * 100));
}

/** Only states worth noticing get a badge; a paper with no map shows nothing. */
export function mapBadge(p: PaperRecord): [Tone, string] | null {
  if (mapping(p)) return ["accent", "Mapping"];
  if (p.status === "failed") return ["danger", "Failed"];
  if (p.graph_version) return ["success", "Map ready"];
  return null;
}

export function MapBadge({ paper }: { paper: PaperRecord }) {
  const badge = mapBadge(paper);
  if (!badge) return null;
  return (
    <Badge tone={badge[0]}>
      {badge[1]}
      {mapping(paper) && (
        <span className="font-mono tabular-nums">{Math.round(workPercent(paper))}%</span>
      )}
    </Badge>
  );
}

/** A finished map is the usual state, so the list marks it with a quiet icon instead of a badge. */
export function MapReady({ paper }: { paper: PaperRecord }) {
  if (mapBadge(paper)?.[1] !== "Map ready") return null;
  return (
    <span title="Map ready" className="flex shrink-0 items-center text-success">
      <Network className="size-3.5" strokeWidth={2} aria-hidden />
      <span className="sr-only">Map ready</span>
    </span>
  );
}

/** The paper icon becomes a checkbox under the pointer, and every row shows checkboxes once one is ticked. */
export function Pick({
  paper,
  selecting,
  checked,
  onChange,
}: {
  paper: PaperRecord;
  selecting: boolean;
  checked: boolean;
  onChange: () => void;
}) {
  const show = selecting ? "" : "opacity-0 group-hover/pick:opacity-100 focus-visible:opacity-100";
  const kind = kindOf(paper);
  return (
    <label
      title={kind.label}
      className="group/pick relative inline-flex size-control-sm shrink-0 cursor-pointer items-center justify-center"
    >
      <input
        type="checkbox"
        aria-label={`Choose ${paper.title}`}
        checked={checked}
        onChange={onChange}
        onDoubleClick={(e) => e.stopPropagation()}
        className={`size-4 cursor-pointer transition-opacity duration-150 ${show}`}
      />
      {!selecting && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-icon transition-opacity duration-150 group-hover/pick:opacity-0 group-has-focus-visible/pick:opacity-0">
          {isReading(paper) ? (
            <Spinner />
          ) : (
            <kind.icon
              className="size-4.75"
              style={{ color: kind.color }}
              strokeWidth={1.75}
              aria-hidden
            />
          )}
        </span>
      )}
    </label>
  );
}

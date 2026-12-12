"use client";

import { useMap, useMapStore } from "@/features/map/store";
import { mindChildren, mindPivot } from "@/features/map/views/mind/layout";
import type { ViewId } from "@/features/map/views/types";
import type { GraphIndex } from "@/lib/graph";
import { branchKey, branchVar } from "@/lib/palette";

const LINE: Record<string, string> = {
  solid: "border-t-[1.5px] border-solid",
  dashed: "border-t-[1.5px] border-dashed",
  dotted: "border-t-2 border-dotted",
};

const RELATIONS: Partial<Record<ViewId, [style: string, text: string][]>> = {
  argument: [
    ["solid", "Supports, or builds on: the arrow points at what it backs"],
    ["dashed", "Contradicts"],
    ["dotted", "Illustrates"],
  ],
  citations: [
    ["solid", "Builds on"],
    ["dashed", "Departs from"],
    ["dotted", "Compared with"],
  ],
};

const ABOUT: Record<ViewId, string> = {
  mind: "The main claim in the centre, its branches around it.",
  layers:
    "The whole paper as an outline, from the main claim down to the sentences each topic came from.",
  argument:
    "Read left to right: the question, the methods, the evidence they give, the claims it backs, the thesis.",
  citations:
    "The work this paper draws on, by theme and year, under the paper's own contributions.",
  stack:
    "Each level of the paper on its own floor: the main claim on top, source sentences at the bottom. Scroll to dive down.",
};

function count(index: GraphIndex, id: string): number {
  return (index.children.get(id) ?? []).reduce((s, c) => s + 1 + count(index, c), 0);
}

const Row = ({ mark, children }: { mark: React.ReactNode; children: React.ReactNode }) => (
  <li className="flex items-center gap-3">
    <span className="flex w-10 shrink-0 justify-center" aria-hidden>
      {mark}
    </span>
    <span>{children}</span>
  </li>
);

/** Explains every mark on the map, and holds the one filter M1 has. */
export function KeyPanel({
  index,
  view,
  top,
  right,
}: {
  index: GraphIndex;
  view: ViewId;
  top: number;
  /** Clear of the details drawer, so the key opens under its button. */
  right: number;
}) {
  const map = useMapStore();
  const open = useMap((s) => s.panel === "key");
  const hideFailed = useMap((s) => s.hideFailed);
  if (!open) return null;
  const branches = mindChildren(index, mindPivot(index), { hideFailed: false });
  return (
    <section
      id="map-key"
      aria-label="Map key"
      data-presence="open"
      style={{ top, right, maxHeight: `calc(100% - ${top + 12}px)` }}
      className="absolute z-40 w-80 overflow-y-auto border border-line-strong bg-surface p-4 text-ui text-body shadow-overlay"
      data-testid="key"
    >
      <p className="mb-4 text-ui text-body">{ABOUT[view]}</p>
      {RELATIONS[view] && (
        <>
          <h2 className="eyebrow mb-3">Arrows</h2>
          <ul className="mb-5 space-y-2">
            {RELATIONS[view]?.map(([style, text]) => (
              <Row key={text} mark={<span className={`w-10 border-muted ${LINE[style]}`} />}>
                {text}
              </Row>
            ))}
          </ul>
        </>
      )}
      <h2 className="eyebrow mb-3">
        {view === "mind" || view === "layers" ? "Branches" : "Colours"}
      </h2>
      <ul className="space-y-1.5">
        {branches.map((b) => {
          const n = index.byId.get(b);
          if (!n) return null;
          return (
            <li key={b} className="flex items-center gap-3">
              <span
                className="h-5 w-10 shrink-0 rounded"
                style={{ background: branchVar(branchKey(n.type), "fill") }}
              />
              <span className="flex-1 truncate">{n.label}</span>
              <span className="font-mono text-caption text-muted">{count(index, b)}</span>
            </li>
          );
        })}
      </ul>
      <h2 className="eyebrow mt-5 mb-3">Marks</h2>
      <ul className="space-y-2">
        <Row
          mark={
            <span className="flex size-[18px] items-center justify-center rounded-full border-[1.5px] border-muted font-mono text-[11px] text-muted">
              4
            </span>
          }
        >
          4 topics inside. Click to open.
        </Row>
        <Row mark={<span className="h-0.5 w-10 border-t-2 border-dashed border-muted" />}>
          Only partly found in the paper
        </Row>
        <Row mark={<span className="size-2 rounded-full bg-accent" />}>New in this paper</Row>
        <Row mark={<span className="h-5 w-10 rounded outline-2 outline-offset-2 outline-accent" />}>
          Selected
        </Row>
        <Row mark={<span className="w-10 border-t border-dashed border-accent" />}>
          Contradicts, when a topic is selected
        </Row>
        <Row mark={<span className="w-10 border-t border-accent" />}>
          Supports, when a topic is selected
        </Row>
      </ul>
      <label className="mt-5 flex cursor-pointer items-center gap-2.5 border-t border-line pt-4">
        <input
          type="checkbox"
          className="size-4 cursor-pointer accent-(--accent)"
          checked={!hideFailed}
          onChange={(e) => map.getState().setHideFailed(!e.target.checked)}
        />
        Show claims that failed verification
      </label>
    </section>
  );
}

"use client";

import { useEffect, useRef } from "react";
import { ClipText } from "@/components/ui/ClipText";
import { useMap, useMapStore } from "@/features/map/store";
import { mindChildren, mindPivot } from "@/features/map/views/mind/layout";
import type { ViewId } from "@/features/map/views/types";
import type { GraphIndex } from "@/lib/graph";
import { branchKey, branchVar } from "@/lib/palette";
import { useEdits } from "@/stores/edits";

const LINE: Record<string, string> = {
  solid: "border-t-[1.5px] border-solid",
  dashed: "border-t-[1.5px] border-dashed",
  dotted: "border-t-2 border-dotted",
};

const HEADING = "eyebrow mb-1.5";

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
  stack: "Each level of the paper on its own floor, the main claim on top. Scroll to dive down.",
};

function count(index: GraphIndex, id: string): number {
  return (index.children.get(id) ?? []).reduce((s, c) => s + 1 + count(index, c), 0);
}

const Row = ({ mark, children }: { mark: React.ReactNode; children: React.ReactNode }) => (
  <li className="flex items-center gap-2.5">
    <span className="flex w-7 shrink-0 justify-center" aria-hidden>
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
  const root = useRef<HTMLElement>(null);
  // A click anywhere else closes the key; its own button is left to toggle it.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const at = e.target as Element;
      if (root.current?.contains(at) || at.closest?.('[aria-controls="map-key"]')) return;
      map.getState().setPanel(null);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, map]);
  if (!open) return null;
  const branches = mindChildren(index, mindPivot(index), { hideFailed: false });
  return (
    <section
      ref={root}
      id="map-key"
      aria-label="Map key"
      data-presence="open"
      style={{ top, right, maxHeight: `calc(100% - ${top + 12}px)` }}
      className="absolute z-40 w-64 overflow-y-auto rounded-md border border-line-strong bg-surface p-3 text-caption text-body shadow-overlay"
      data-testid="key"
    >
      <p className="mb-3 text-muted">{ABOUT[view]}</p>
      {RELATIONS[view] && (
        <>
          <h2 className={HEADING}>Arrows</h2>
          <ul className="mb-3 space-y-1">
            {RELATIONS[view]?.map(([style, text]) => (
              <Row key={text} mark={<span className={`w-7 border-muted ${LINE[style]}`} />}>
                {text}
              </Row>
            ))}
          </ul>
        </>
      )}
      <h2 className={HEADING}>{view === "mind" || view === "layers" ? "Branches" : "Colours"}</h2>
      <ul className="space-y-1">
        {branches.map((b) => {
          const n = index.byId.get(b);
          if (!n) return null;
          return (
            <li key={b} className="flex items-start gap-2.5">
              <span
                className="mt-[3px] h-3.5 w-7 shrink-0 rounded-xs"
                style={{ background: branchVar(branchKey(n.type), "fill") }}
              />
              <ClipText className="flex-1">{n.label}</ClipText>
              <span className="font-mono text-muted tabular-nums">{count(index, b)}</span>
            </li>
          );
        })}
      </ul>
      <h2 className={`${HEADING} mt-3`}>Marks</h2>
      <ul className="space-y-1">
        <Row
          mark={
            <span className="flex size-4 items-center justify-center rounded-full border-[1.5px] border-muted font-mono text-[11px] text-muted">
              4
            </span>
          }
        >
          4 topics inside. Click to open.
        </Row>
        <Row mark={<span className="h-0.5 w-7 border-t-2 border-dashed border-muted" />}>
          Only partly found in the paper
        </Row>
        <Row mark={<span className="size-1.5 rounded-full bg-accent" />}>New in this paper</Row>
        <Row
          mark={
            <span className="h-3 w-6 rounded-xs outline-[1.5px] outline-offset-2 outline-accent" />
          }
        >
          Selected
        </Row>
        <Row mark={<span className="w-7 border-t border-dashed border-accent" />}>
          Contradicts, when a topic is selected
        </Row>
        <Row mark={<span className="w-7 border-t border-accent" />}>
          Supports, when a topic is selected
        </Row>
      </ul>
      <label className="mt-3 flex cursor-pointer items-center gap-2 border-t border-line pt-2.5">
        <input
          type="checkbox"
          className="size-3.5 cursor-pointer"
          checked={!hideFailed}
          onChange={(e) => map.getState().setHideFailed(!e.target.checked)}
        />
        Show claims that failed verification
      </label>
      {index.paperId && index.hidden && index.hidden.length > 0 && (
        <>
          <h2 className={`${HEADING} mt-3 border-t border-line pt-2.5`}>Hidden by you</h2>
          <ul className="space-y-0.5">
            {index.hidden.map(({ edit, node }) => (
              <li key={edit.node_id} className="flex items-center gap-2">
                <ClipText className="flex-1">{node.label}</ClipText>
                <button
                  type="button"
                  className="shrink-0 rounded-sm px-1.5 py-0.5 text-accent hover:bg-hover"
                  aria-label={`Show “${node.label}” again`}
                  onClick={() =>
                    index.paperId &&
                    void useEdits.getState().change(index.paperId, node, { hidden: false }, edit)
                  }
                >
                  Show
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

"use client";

import { useEffect, useRef } from "react";
import { formatNumber, spanPlace, statusText } from "@/lib/describe";
import { EDGE_LABEL, type GraphIndex, isUnverified, TYPE_LABEL } from "@/lib/graph";
import { primarySelection, useMap } from "@/state/store";
import type { Edge, Node } from "@/types/papergraph";
import type { MindLayout } from "@/views/mind/layout";

const VIEW_NAMES = {
  mind: "Mind map",
  layers: "Depth layers",
  argument: "Argument graph",
  citations: "Citation context",
};
const ARGUMENT = new Set<Node["type"]>(["gist", "claim", "method", "result", "limitation"]);

function viewsOf(n: Node, inMind: boolean): (keyof typeof VIEW_NAMES)[] {
  const out: (keyof typeof VIEW_NAMES)[] = [];
  if (inMind) out.push("mind");
  out.push("layers");
  if (ARGUMENT.has(n.type) && !n.synthetic) out.push("argument");
  if (n.type === "prior_work" || n.contribution) out.push("citations");
  return out;
}

function depthOf(index: GraphIndex, id: string): number {
  let d = 0;
  for (let p = index.parent.get(id); p !== undefined; p = index.parent.get(p)) d++;
  return d;
}

const H3 = ({ children }: { children: string }) => (
  <h3 className="eyebrow mt-8 mb-3">{children}</h3>
);

export function Inspector({
  index,
  layout,
  reachable,
}: {
  index: GraphIndex;
  layout: MindLayout | null;
  reachable: ReadonlySet<string>;
}) {
  const id = useMap(primarySelection);
  const count = useMap((s) => s.selected.length);
  const open = useMap((s) => s.inspectorOpen);
  const focusTick = useMap((s) => s.inspectorFocusTick);
  const heading = useRef<HTMLHeadingElement>(null);
  const n = id ? index.byId.get(id) : undefined;

  useEffect(() => {
    if (focusTick > 0) heading.current?.focus();
  }, [focusTick]);

  if (!open) return null;
  if (!n) return <PaperSummary index={index} />;

  const status = statusText(n);
  const connections = new Map<string, { edge: Edge; other: Node }[]>();
  for (const e of index.edgesOf.get(n.id) ?? []) {
    const outgoing = e.source === n.id;
    const other = index.byId.get(outgoing ? e.target : e.source);
    if (!other) continue;
    const key = EDGE_LABEL[e.type][outgoing ? 0 : 1];
    const list = connections.get(key) ?? [];
    list.push({ edge: e, other });
    connections.set(key, list);
  }
  const meta = [TYPE_LABEL[n.type], `depth ${depthOf(index, n.id)}`];
  if (n.contribution) meta.push("new in this paper");
  const ref = n.reference;

  return (
    <div className="px-5 py-5" data-testid="inspector">
      {count > 1 && (
        <p className="mb-3 text-[13px] text-muted">{count} nodes selected. Showing the last one.</p>
      )}
      <p className="eyebrow">{meta.join(" · ")}</p>
      <h2 ref={heading} tabIndex={-1} className="mt-2 text-[19px] leading-snug outline-none">
        {n.label}
      </h2>
      {ref && (
        <p className="mt-2 text-[13px] text-muted">
          {[ref.authors_display ?? ref.authors?.slice(0, 3).join(", "), ref.venue, ref.year]
            .filter(Boolean)
            .join(", ")}
          {ref.title && ref.title !== n.label ? <span className="block">{ref.title}</span> : null}
        </p>
      )}
      {n.summary && <p className="mt-3 text-[15px] text-body">{n.summary}</p>}

      <div className="mt-5 flex items-center gap-3">
        <span className="eyebrow w-24 shrink-0">Importance</span>
        <div
          className="h-1 flex-1 bg-hover"
          role="img"
          aria-label={`Importance ${n.importance.toFixed(2)} of 1`}
        >
          <div className="h-full bg-accent" style={{ width: `${n.importance * 100}%` }} />
        </div>
        <span className="font-mono text-[13px] text-muted">{n.importance.toFixed(2)}</span>
      </div>

      {status && (
        <div className="mt-3 flex items-start gap-3">
          <span className="eyebrow w-24 shrink-0 pt-px">Status</span>
          <div className="text-[13px]">
            <span
              className={`inline-block border px-1.5 font-mono ${isUnverified(n) ? "border-dashed border-line-strong text-body" : n.verification?.status === "failed" ? "border-ink text-ink" : "border-accent text-accent"}`}
            >
              {status}
            </span>
            {n.verification?.note && <p className="mt-1.5 text-muted">{n.verification.note}</p>}
          </div>
        </div>
      )}

      {n.metrics && n.metrics.length > 0 && (
        <>
          <H3>Numbers</H3>
          <ul className="divide-y divide-line border-y border-line">
            {n.metrics.map((m) => (
              <li key={`${m.name}-${m.dataset ?? ""}`} className="py-2.5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[13px] text-body">
                    {m.name}
                    {m.dataset && <span className="text-muted">, {m.dataset}</span>}
                  </span>
                  <span className="font-mono text-[15px] text-ink">
                    {formatNumber(m.value)}
                    {m.unit ? ` ${m.unit}` : ""}
                  </span>
                </div>
                {m.baseline_value != null && (
                  <p className="mt-0.5 text-[13px] text-muted">
                    vs {formatNumber(m.baseline_value)}
                    {m.baseline_name ? ` (${m.baseline_name})` : ""}
                    {m.higher_is_better != null
                      ? `, ${m.higher_is_better ? "higher" : "lower"} is better`
                      : ""}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {n.attributes && Object.keys(n.attributes).length > 0 && (
        <>
          <H3>Facts</H3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px]">
            {Object.entries(n.attributes).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted">{k.replaceAll("_", " ")}</dt>
                <dd className="font-mono text-ink">
                  {typeof v === "number" ? formatNumber(v) : v}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}

      <H3>Source</H3>
      {n.spans && n.spans.length > 0 ? (
        n.spans.map((s) => (
          <figure
            key={`${s.page}-${s.quote.slice(0, 24)}`}
            className="mb-4 border-l-2 border-accent pl-3"
          >
            <blockquote className="quote text-[15px] leading-relaxed">{s.quote}</blockquote>
            <figcaption className="mt-1.5 font-mono text-[13px] text-muted">
              {spanPlace(s)}
            </figcaption>
          </figure>
        ))
      ) : (
        <p className="text-[13px] text-muted">
          A grouping made for the views. It has no source sentence.
        </p>
      )}
      <button
        type="button"
        disabled
        className="mt-1 h-8 border border-line px-3 font-mono text-[13px] text-icon"
        title="The PDF reader arrives in M3"
      >
        Open in PDF
      </button>

      {connections.size > 0 && (
        <>
          <H3>Connections</H3>
          {[...connections].map(([label, items]) => (
            <div key={label} className="mb-4">
              <p className="mb-1.5 text-[13px] text-muted">{label}</p>
              <ul className="flex flex-col">
                {items.map(({ edge, other }) => (
                  <li key={edge.id}>
                    <button
                      type="button"
                      className="-mt-px w-full border border-line px-3 py-2 text-left hover:bg-hover"
                      onClick={() => useMap.getState().select(other.id, { fly: true })}
                    >
                      <span className="eyebrow block text-[11px]">{TYPE_LABEL[other.type]}</span>
                      <span className="text-[14px] text-ink">{other.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </>
      )}

      <H3>Shown in</H3>
      <ul className="flex flex-wrap gap-1.5">
        {viewsOf(n, reachable.has(n.id)).map((v) => (
          <li
            key={v}
            className={`border px-2 py-0.5 font-mono text-[13px] ${v === "mind" ? "border-accent text-accent" : "border-line text-muted"}`}
          >
            {VIEW_NAMES[v]}
          </li>
        ))}
      </ul>
      {layout && !layout.placed.has(n.id) && reachable.has(n.id) && (
        <p className="mt-3 text-[13px] text-muted">
          Hidden under a collapsed node. Double-click its parent to open it.
        </p>
      )}
    </div>
  );
}

function PaperSummary({ index }: { index: GraphIndex }) {
  const { paper } = index.graph;
  const gist = index.byId.get(index.graph.root_id);
  const authors = paper.authors ?? [];
  return (
    <div className="px-5 py-5">
      <p className="eyebrow">Paper</p>
      <h2 className="mt-2 text-[19px] leading-snug">{paper.title}</h2>
      {authors.length > 0 && (
        <p className="mt-2 text-[13px] text-muted">
          {authors.slice(0, 3).join(", ")}
          {authors.length > 3 ? " and others" : ""}
          {paper.venue ? `, ${paper.venue}` : ""}
          {paper.year ? ` ${paper.year}` : ""}
        </p>
      )}
      {gist && (
        <>
          <H3>Gist</H3>
          <p className="text-[15px] text-emphasis">{gist.label}</p>
          {gist.summary && <p className="mt-2 text-[14px] text-body">{gist.summary}</p>}
        </>
      )}
      <H3>Getting around</H3>
      <ul className="space-y-1.5 text-[13px] text-body">
        <li>Drag to pan. Scroll or pinch to zoom; zooming in reveals summaries, then quotes.</li>
        <li>Click a node to select it, shift-click to add more. Esc clears.</li>
        <li>Double-click a node with a count badge to open it.</li>
        <li>
          Arrow keys move between connected nodes. Tab walks by importance. Enter opens details.
        </li>
      </ul>
    </div>
  );
}

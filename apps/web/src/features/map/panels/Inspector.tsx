"use client";

import { FileText, MessagesSquare, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { MathText } from "@/components/MathText";
import { primarySelection, useMap } from "@/features/map/store";
import type { ViewLayout } from "@/features/map/views/types";
import { formatNumber, spanPlace, statusText } from "@/lib/describe";
import { branchOf, EDGE_LABEL, type GraphIndex, isUnverified, TYPE_LABEL } from "@/lib/graph";
import { useAsk } from "@/stores/ask";
import type { Edge, Node, SourceSpan } from "@/types/papergraph";
import { nodeColour } from "./colour";

const H3 = ({ children }: { children: string }) => (
  <h3 className="eyebrow mt-7 mb-2.5">{children}</h3>
);

/** Details of the selected topic, in a drawer that opens with the selection. */
export function Inspector({
  index,
  layout,
  onOpenSource,
}: {
  index: GraphIndex;
  layout: ViewLayout | null;
  onOpenSource?: (spans: SourceSpan[]) => void;
}) {
  const id = useMap(primarySelection);
  const count = useMap((s) => s.selected.length);
  const focusTick = useMap((s) => s.inspectorFocusTick);
  const heading = useRef<HTMLHeadingElement>(null);
  const n = id ? index.byId.get(id) : undefined;

  useEffect(() => {
    if (focusTick > 0) heading.current?.focus();
  }, [focusTick]);

  if (!n) return null;

  const status = statusText(n);
  const connections = new Map<string, { edge: Edge; other: Node }[]>();
  for (const e of index.edgesOf.get(n.id) ?? []) {
    if (e.type === "contains") continue;
    const outgoing = e.source === n.id;
    const other = index.byId.get(outgoing ? e.target : e.source);
    if (!other) continue;
    const key = EDGE_LABEL[e.type][outgoing ? 0 : 1];
    const list = connections.get(key) ?? [];
    list.push({ edge: e, other });
    connections.set(key, list);
  }
  const kids = index.children.get(n.id) ?? [];
  const branch = branchOf(index, n.id);
  const branchName = branch ? index.byId.get(branch)?.label : "Main claim";
  const ref = n.reference;
  const hidden = layout && !layout.placed.has(n.id);

  return (
    <div className="flex h-full flex-col" data-testid="inspector">
      <div className="flex items-center gap-2 border-b border-line py-2 pr-2 pl-5">
        <span
          className="size-2.5 shrink-0 rounded-full"
          style={{ background: nodeColour(index, n.id) }}
        />
        <p className="min-w-0 flex-1 truncate text-[13px] text-muted">
          {TYPE_LABEL[n.type]}
          {branch && branch !== n.id && branchName ? ` in ${branchName}` : ""}
        </p>
        <button
          type="button"
          aria-label="Close details"
          title="Close (Esc)"
          className="flex size-8 items-center justify-center text-icon hover:bg-hover hover:text-ink"
          onClick={() => useMap.getState().select(null)}
        >
          <X className="size-[18px]" strokeWidth={1.75} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-5 pt-4 pb-8">
        {count > 1 && (
          <p className="mb-3 text-[13px] text-muted">
            {count} topics selected. Showing the last one.
          </p>
        )}
        <h2
          ref={heading}
          tabIndex={-1}
          className="font-sans text-[20px] leading-snug font-medium outline-none"
        >
          <MathText text={n.label} />
        </h2>
        {ref && (
          <p className="mt-1.5 text-[13px] text-muted">
            {[ref.authors_display ?? ref.authors?.slice(0, 3).join(", "), ref.venue, ref.year]
              .filter(Boolean)
              .join(", ")}
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-1.5 text-[13px]">
          {status && (
            <span
              className={`border px-1.5 ${isUnverified(n) ? "border-dashed border-line-strong text-body" : n.verification?.status === "failed" ? "border-ink text-ink" : "border-accent text-accent"}`}
            >
              {status}
            </span>
          )}
          {n.contribution && (
            <span className="border border-accent bg-accent-pale px-1.5 text-accent">
              new in this paper
            </span>
          )}
          <span className="border border-line px-1.5 text-muted">
            importance {n.importance.toFixed(2)}
          </span>
        </div>
        {n.summary && (
          <p className="mt-4 text-[15px] leading-relaxed text-body">
            <MathText text={n.summary} />
          </p>
        )}
        <button
          type="button"
          className="mt-3 inline-flex h-8 items-center gap-2 border border-line px-3 text-[13px] text-body hover:bg-hover hover:text-ink"
          onClick={() =>
            useAsk.getState().request({
              kind: "topic",
              label: n.label,
              text: [n.label, n.summary, ...(n.spans ?? []).map((sp) => sp.quote)]
                .filter(Boolean)
                .join("\n"),
            })
          }
        >
          <MessagesSquare className="size-4" strokeWidth={1.75} />
          Ask about this topic
        </button>

        {n.spans && n.spans.length > 0 && (
          <>
            <H3>From the paper</H3>
            {n.spans.map((s) => (
              <figure
                key={`${s.page}-${s.quote.slice(0, 24)}`}
                className="mb-4 border-l-2 pl-3"
                style={{ borderColor: nodeColour(index, n.id) }}
              >
                <blockquote className="quote text-[15px] leading-relaxed">{s.quote}</blockquote>
                <figcaption className="mt-1.5 text-[13px] text-muted">{spanPlace(s)}</figcaption>
              </figure>
            ))}
            {n.verification?.note && (
              <p className="text-[13px] text-muted">{n.verification.note}</p>
            )}
            {onOpenSource && n.spans.some((s) => s.bboxes?.length) && (
              <button
                type="button"
                className="mt-2 flex h-8 items-center gap-2 border border-line px-3 text-[13px] text-body hover:bg-hover hover:text-ink"
                onClick={() => onOpenSource(n.spans ?? [])}
              >
                <FileText className="size-4" strokeWidth={1.75} />
                Show in the PDF
              </button>
            )}
          </>
        )}

        {n.metrics && n.metrics.length > 0 && (
          <>
            <H3>Numbers</H3>
            <ul className="divide-y divide-line border-y border-line">
              {n.metrics.map((m) => (
                <li key={`${m.name}-${m.dataset ?? ""}`} className="py-2.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[14px] text-body">
                      {m.name}
                      {m.dataset && <span className="text-muted">, {m.dataset}</span>}
                    </span>
                    <span className="font-mono text-[15px] whitespace-nowrap text-ink">
                      {formatNumber(m.value)}
                      {m.unit ? ` ${m.unit}` : ""}
                    </span>
                  </div>
                  {m.baseline_value != null && (
                    <p className="mt-0.5 text-[13px] text-muted">
                      vs {formatNumber(m.baseline_value)}
                      {m.baseline_name ? ` (${m.baseline_name})` : ""}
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
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[14px]">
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

        {kids.length > 0 && (
          <>
            <H3>{`Inside (${kids.length})`}</H3>
            <TopicList index={index} ids={kids} />
          </>
        )}

        {connections.size > 0 && (
          <>
            <H3>Connections</H3>
            {[...connections].map(([label, items]) => (
              <div key={label} className="mb-3">
                <p className="mb-1 text-[13px] text-muted">{label}</p>
                <TopicList index={index} ids={items.map((i) => i.other.id)} />
              </div>
            ))}
          </>
        )}

        {hidden && (
          <p className="mt-6 text-[13px] text-muted">
            {n.verification?.status === "failed"
              ? "Hidden on the map because it failed verification. Turn it on under Key."
              : layout?.view === "mind"
                ? "Not drawn on the mind map. Prior work belongs to the citation view."
                : "Not part of this view. Switch views to see it."}
          </p>
        )}
      </div>
    </div>
  );
}

function TopicList({ index, ids }: { index: GraphIndex; ids: string[] }) {
  return (
    <ul className="flex flex-col">
      {ids.map((id) => {
        const o = index.byId.get(id);
        if (!o) return null;
        return (
          <li key={id}>
            <button
              type="button"
              className="flex w-full items-start gap-2.5 px-2 py-1.5 text-left hover:bg-hover"
              onClick={() => useMap.getState().select(id, { fly: true })}
            >
              <span
                className="mt-[7px] size-2 shrink-0 rounded-full"
                style={{ background: nodeColour(index, id) }}
              />
              <span className="text-[14px] text-ink">
                <MathText text={o.label} />
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

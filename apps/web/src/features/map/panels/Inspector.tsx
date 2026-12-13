"use client";

import { FileText, MessagesSquare, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { MathText } from "@/components/MathText";
import { PanelHeader } from "@/components/PanelHeader";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Section } from "@/components/ui/Section";
import { primarySelection, useMap, useMapStore } from "@/features/map/store";
import type { ViewLayout } from "@/features/map/views/types";
import { formatNumber, spanPlace, statusText } from "@/lib/describe";
import { branchOf, EDGE_LABEL, type GraphIndex, isUnverified, TYPE_LABEL } from "@/lib/graph";
import { useAsk } from "@/stores/ask";
import type { Edge, Node, SourceSpan } from "@/types/papergraph";
import { nodeColour } from "./colour";

/** Details of the selected topic, in a drawer that opens with the selection. */
export function Inspector({
  index,
  layout,
  onOpenSource,
  onClose,
  bare = false,
}: {
  index: GraphIndex;
  layout: ViewLayout | null;
  onOpenSource?: (spans: SourceSpan[]) => void;
  /** Offered in the map's drawer; a dock panel closes from its own tab. */
  onClose?: () => void;
  /** No header row, as the map's title row already toggles the drawer; the topic's kind goes above its name. */
  bare?: boolean;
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

  const kindLine = (
    <>
      <span
        className="size-2.5 shrink-0 rounded-full"
        style={{ background: nodeColour(index, n.id) }}
      />
      <p className="min-w-0 flex-1 truncate text-caption text-muted">
        {TYPE_LABEL[n.type]}
        {branch && branch !== n.id && branchName ? ` in ${branchName}` : ""}
      </p>
    </>
  );

  return (
    <div className="flex h-full flex-col" data-testid="inspector">
      {!bare && (
        <PanelHeader className="gap-2 pr-1 pl-gutter">
          {kindLine}
          {onClose && (
            <IconButton icon={X} label="Close details" shortcut="Esc" onClick={onClose} />
          )}
        </PanelHeader>
      )}
      <div className="flex-1 overflow-y-auto pb-8">
        <div className="px-gutter pt-4 pb-2">
          {bare && <div className="mb-2 flex items-center gap-2">{kindLine}</div>}
          {count > 1 && (
            <p className="mb-3 text-caption text-muted">
              {count} topics selected. Showing the last one.
            </p>
          )}
          <h2
            ref={heading}
            tabIndex={-1}
            className="font-sans text-heading leading-snug font-medium outline-none"
          >
            <MathText text={n.label} />
          </h2>
          {ref && (
            <p className="mt-1.5 text-caption text-muted">
              {[ref.authors_display ?? ref.authors?.slice(0, 3).join(", "), ref.venue, ref.year]
                .filter(Boolean)
                .join(", ")}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-1.5">
            {status && (
              <Badge
                tone={
                  isUnverified(n)
                    ? "neutral"
                    : n.verification?.status === "failed"
                      ? "danger"
                      : "success"
                }
              >
                {status}
              </Badge>
            )}
            {n.contribution && <Badge tone="accent">new in this paper</Badge>}
            <Badge>importance {n.importance.toFixed(2)}</Badge>
          </div>
          {n.summary && (
            <p className="mt-4 text-reading leading-relaxed text-body">
              <MathText text={n.summary} />
            </p>
          )}
          <Button
            icon={MessagesSquare}
            className="mt-3"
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
            Ask about this topic
          </Button>
        </div>

        {n.spans && n.spans.length > 0 && (
          <Section title="From the paper">
            {n.spans.map((s) => (
              <figure
                key={`${s.page}-${s.quote.slice(0, 24)}`}
                className="mb-4 border-l-2 pl-3"
                style={{ borderColor: nodeColour(index, n.id) }}
              >
                <blockquote className="quote text-reading leading-relaxed">{s.quote}</blockquote>
                <figcaption className="mt-1.5 text-caption text-muted">{spanPlace(s)}</figcaption>
              </figure>
            ))}
            {n.verification?.note && (
              <p className="text-caption text-muted">{n.verification.note}</p>
            )}
            {onOpenSource && n.spans.some((s) => s.bboxes?.length) && (
              <Button icon={FileText} className="mt-2" onClick={() => onOpenSource(n.spans ?? [])}>
                Show in the PDF
              </Button>
            )}
          </Section>
        )}

        {n.metrics && n.metrics.length > 0 && (
          <Section title="Numbers" count={n.metrics.length}>
            <ul className="divide-y divide-line border-y border-line">
              {n.metrics.map((m) => (
                <li key={`${m.name}-${m.dataset ?? ""}`} className="py-2.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-ui text-body">
                      {m.name}
                      {m.dataset && <span className="text-muted">, {m.dataset}</span>}
                    </span>
                    <span className="font-mono text-reading whitespace-nowrap text-ink">
                      {formatNumber(m.value)}
                      {m.unit ? ` ${m.unit}` : ""}
                    </span>
                  </div>
                  {m.baseline_value != null && (
                    <p className="mt-0.5 text-caption text-muted">
                      vs {formatNumber(m.baseline_value)}
                      {m.baseline_name ? ` (${m.baseline_name})` : ""}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {n.attributes && Object.keys(n.attributes).length > 0 && (
          <Section title="Facts">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-ui">
              {Object.entries(n.attributes).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted">{k.replaceAll("_", " ")}</dt>
                  <dd className="font-mono text-ink">
                    {typeof v === "number" ? formatNumber(v) : v}
                  </dd>
                </div>
              ))}
            </dl>
          </Section>
        )}

        {kids.length > 0 && (
          <Section title="Inside" count={kids.length}>
            <TopicList index={index} ids={kids} />
          </Section>
        )}

        {connections.size > 0 && (
          <Section title="Connections">
            {[...connections].map(([label, items]) => (
              <div key={label} className="mb-3">
                <p className="mb-1 text-caption text-muted">{label}</p>
                <TopicList index={index} ids={items.map((i) => i.other.id)} />
              </div>
            ))}
          </Section>
        )}

        {hidden && (
          <p className="mt-6 px-gutter text-caption text-muted">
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
  const map = useMapStore();
  return (
    <ul className="flex flex-col">
      {ids.map((id) => {
        const o = index.byId.get(id);
        if (!o) return null;
        return (
          <li key={id}>
            <button
              type="button"
              className="-mx-2 flex min-h-control w-[calc(100%+1rem)] items-start gap-2.5 px-2 py-1.5 text-left hover:bg-hover"
              onClick={() => map.getState().select(id, { fly: true })}
            >
              <span
                className="mt-[7px] size-2 shrink-0 rounded-full"
                style={{ background: nodeColour(index, id) }}
              />
              <span className="text-ui text-ink">
                <MathText text={o.label} />
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

"use client";

import {
  ArrowDown,
  ArrowUp,
  Check,
  EyeOff,
  FileText,
  Hash,
  ListChecks,
  ListTree,
  type LucideIcon,
  NotebookPen,
  Pencil,
  Quote,
  RotateCcw,
  StickyNote,
  Trash2,
  Waypoints,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { MathText } from "@/components/MathText";
import { Menu, menuDanger } from "@/components/Menu";
import { PanelHeader } from "@/components/PanelHeader";
import { Badge } from "@/components/ui/Badge";
import { IconButton } from "@/components/ui/IconButton";
import { Section } from "@/components/ui/Section";
import { PaperChat } from "@/components/ui/WindowIcons";
import { primarySelection, useMap, useMapStore } from "@/features/map/store";
import type { ViewLayout } from "@/features/map/views/types";
import { formatNumber, spanPlace, statusText } from "@/lib/describe";
import { branchOf, EDGE_LABEL, type GraphIndex, isUnverified, TYPE_LABEL } from "@/lib/graph";
import { useAsk } from "@/stores/ask";
import { type Change, useEdits } from "@/stores/edits";
import { notify } from "@/stores/notices";
import type { Edge, Node, SourceSpan } from "@/types/papergraph";
import { nodeColour } from "./colour";

/** Details of the selected topic, in a drawer that opens with the selection. */
export function Inspector({
  index,
  layout,
  onOpenSource,
  onClose,
  closeIcon = X,
  bare = false,
}: {
  index: GraphIndex;
  layout: ViewLayout | null;
  onOpenSource?: (spans: SourceSpan[]) => void;
  /** Offered in the map's drawer; a dock panel closes from its own tab. */
  onClose?: () => void;
  /** The map's drawer folds away with an arrow pointing the way it goes. */
  closeIcon?: LucideIcon;
  /** No header row, as the map's title row already toggles the drawer; the topic's kind goes above its name. */
  bare?: boolean;
}) {
  const id = useMap(primarySelection);
  const count = useMap((s) => s.selected.length);
  const focusTick = useMap((s) => s.inspectorFocusTick);
  const heading = useRef<HTMLHeadingElement>(null);
  const n = id ? index.byId.get(id) : undefined;
  const store = useMapStore();
  const [renaming, setRenaming] = useState(false);
  const [noting, setNoting] = useState(false);
  const nameBox = useRef<HTMLInputElement>(null);
  const noteBox = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (focusTick > 0) heading.current?.focus();
  }, [focusTick]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a different topic closes what was open for the last one
  useEffect(() => {
    setRenaming(false);
    setNoting(false);
  }, [id]);
  useEffect(() => {
    if (renaming) nameBox.current?.select();
  }, [renaming]);
  useEffect(() => {
    if (noting) noteBox.current?.focus();
  }, [noting]);

  if (!n) return null;

  const paperId = index.paperId;
  const edit = index.edits?.get(n.id);
  const change = (c: Change) => {
    if (paperId) void useEdits.getState().change(paperId, index.built?.get(n.id) ?? n, c, edit);
  };
  const step = (by: number) =>
    change({ importance: Math.min(1, Math.max(0, Math.round((n.importance + by) * 100) / 100)) });
  const hide = () => {
    const key = edit?.node_id ?? n.id;
    change({ hidden: true });
    store.getState().select(null);
    notify({
      text: `Hid “${n.label}” from the map.`,
      action: {
        label: "Undo",
        run: () => {
          if (!paperId) return;
          const landed = useEdits.getState().byPaper[paperId]?.find((e) => e.node_id === key);
          void useEdits
            .getState()
            .change(paperId, index.built?.get(n.id) ?? n, { hidden: false }, landed);
        },
      },
    });
  };
  const rename = (value: string) => {
    setRenaming(false);
    const v = value.trim();
    if (v && v !== n.label) change({ label: v });
  };
  const changed = edit && !edit.added && (edit.label || edit.importance != null);

  const status = statusText(n);
  const verified = status !== null && n.verification?.status === "verified";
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
      <p className="min-w-0 flex-1 fade-end text-caption text-muted">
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
            <IconButton
              icon={closeIcon}
              label={closeIcon === X ? "Close details" : "Collapse details"}
              shortcut="Esc"
              onClick={onClose}
            />
          )}
        </PanelHeader>
      )}
      <div className="flex-1 overflow-y-auto pb-8">
        <div className="px-gutter pt-4 pb-2">
          {bare && (
            <div className="-mr-3 mb-1 flex min-h-control-sm items-center gap-2">
              {kindLine}
              {onClose && closeIcon !== X && (
                <IconButton
                  icon={closeIcon}
                  size="sm"
                  label="Collapse details"
                  shortcut="Esc"
                  onClick={onClose}
                />
              )}
            </div>
          )}
          {count > 1 && (
            <p className="mb-3 text-caption text-muted">
              {count} topics selected. Showing the last one.
            </p>
          )}
          <div className="flex items-start gap-2">
            {renaming ? (
              <input
                ref={nameBox}
                aria-label="Topic name"
                defaultValue={n.label}
                maxLength={300}
                className="min-w-0 flex-1 rounded-sm border border-accent bg-surface px-2 py-1 font-sans text-heading leading-snug font-medium text-ink outline-none"
                onBlur={(e) => rename(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") rename(e.currentTarget.value);
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setRenaming(false);
                  }
                }}
              />
            ) : (
              <h2
                ref={heading}
                tabIndex={-1}
                className="min-w-0 flex-1 font-sans text-heading leading-snug font-medium outline-none"
              >
                <MathText text={n.label} />
              </h2>
            )}
            <IconButton
              icon={PaperChat}
              label="Ask about this topic"
              className="shrink-0"
              onClick={() =>
                useAsk.getState().request({
                  kind: "topic",
                  label: n.label,
                  text: [n.label, n.summary, ...(n.spans ?? []).map((sp) => sp.quote)]
                    .filter(Boolean)
                    .join("\n"),
                })
              }
            />
            {paperId && (
              <Menu label="Change this topic" className="shrink-0">
                {(item) => (
                  <>
                    <button type="button" className={item} onClick={() => setRenaming(true)}>
                      <Pencil className="size-4 text-icon" /> Rename
                    </button>
                    <button
                      type="button"
                      className={item}
                      disabled={n.importance >= 1}
                      onClick={() => step(0.1)}
                    >
                      <ArrowUp className="size-4 text-icon" /> More central
                    </button>
                    <button
                      type="button"
                      className={item}
                      disabled={n.importance <= 0}
                      onClick={() => step(-0.1)}
                    >
                      <ArrowDown className="size-4 text-icon" /> Less central
                    </button>
                    {!edit?.note && (
                      <button type="button" className={item} onClick={() => setNoting(true)}>
                        <StickyNote className="size-4 text-icon" /> Add a note
                      </button>
                    )}
                    {edit?.added && (
                      <button
                        type="button"
                        className={menuDanger(item)}
                        onClick={() => void useEdits.getState().reset(paperId, edit.node_id)}
                      >
                        <Trash2 className="size-4 text-icon" /> Remove from the map
                      </button>
                    )}
                    {n.id !== index.graph.root_id && !edit?.added && (
                      <button type="button" className={menuDanger(item)} onClick={hide}>
                        <EyeOff className="size-4 text-icon" /> Hide from the map
                      </button>
                    )}
                    {edit && !edit.added && (
                      <button
                        type="button"
                        className={item}
                        onClick={() => void useEdits.getState().reset(paperId, edit.node_id)}
                      >
                        <RotateCcw className="size-4 text-icon" /> Undo my changes
                      </button>
                    )}
                  </>
                )}
              </Menu>
            )}
          </div>
          {ref && (
            <p className="mt-1.5 text-caption text-muted">
              {[ref.authors_display ?? ref.authors?.slice(0, 3).join(", "), ref.venue, ref.year]
                .filter(Boolean)
                .join(", ")}
            </p>
          )}
          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-caption">
            {verified ? (
              <span title="Verified against the paper" className="flex items-center text-success">
                <Check className="size-4" strokeWidth={2.25} aria-hidden />
                <span className="sr-only">Verified</span>
              </span>
            ) : (
              status && (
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
              )
            )}
            <span
              title="How central it is to the paper"
              className="font-mono text-muted tabular-nums"
            >
              <span className="sr-only">Importance </span>
              {Math.round(n.importance * 100)}%
            </span>
            {n.contribution && <Badge tone="accent">new in this paper</Badge>}
            {edit?.added && <span className="text-muted">Added by you from the chat</span>}
            {changed && (
              <span
                className="text-muted"
                title={edit.label ? `The map called it “${edit.anchor_label}”` : undefined}
              >
                Changed by you
              </span>
            )}
          </div>
          {n.summary && (
            <p className="mt-4 text-reading leading-relaxed text-body">
              <MathText text={n.summary} />
            </p>
          )}
        </div>

        {(edit?.note || noting) && (
          <Section title="Your note" icon={NotebookPen}>
            <textarea
              ref={noteBox}
              key={edit?.updated_at ?? n.id}
              aria-label="Your note on this topic"
              defaultValue={edit?.note ?? ""}
              rows={3}
              maxLength={4000}
              className="w-full resize-y rounded-sm border border-edge bg-surface px-2.5 py-1.5 text-reading leading-relaxed text-ink outline-none focus:border-accent"
              onBlur={(e) => {
                setNoting(false);
                if (e.currentTarget.value !== (edit?.note ?? ""))
                  change({ note: e.currentTarget.value });
              }}
            />
          </Section>
        )}

        {n.spans && n.spans.length > 0 && (
          <Section title={n.spans.length > 1 ? "Citations" : "Citation"} icon={Quote}>
            {n.spans.map((s) => (
              <figure
                key={`${s.page}-${s.quote.slice(0, 24)}`}
                className="mb-4 border-l-2 pl-3"
                style={{ borderColor: nodeColour(index, n.id) }}
              >
                <blockquote className="quote text-reading leading-relaxed">{s.quote}</blockquote>
                <figcaption className="mt-1 flex min-h-control-sm items-center gap-2 text-caption text-muted">
                  <span className="min-w-0 flex-1">{spanPlace(s)}</span>
                  {onOpenSource && s.bboxes?.length ? (
                    <IconButton
                      icon={FileText}
                      size="sm"
                      label="Show in the PDF"
                      onClick={() => onOpenSource([s])}
                    />
                  ) : null}
                </figcaption>
              </figure>
            ))}
            {n.verification?.note && (
              <p className="text-caption text-muted">{n.verification.note}</p>
            )}
          </Section>
        )}

        {n.metrics && n.metrics.length > 0 && (
          <Section title="Numbers" icon={Hash} count={n.metrics.length}>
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
          <Section title="Facts" icon={ListChecks}>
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
          <Section title="Inside" icon={ListTree} count={kids.length}>
            <TopicList index={index} ids={kids} />
          </Section>
        )}

        {connections.size > 0 && (
          <Section title="Connections" icon={Waypoints}>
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

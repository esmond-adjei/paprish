"use client";

import {
  mergeAttributes,
  Node,
  NodeViewWrapper,
  type ReactNodeViewProps,
  ReactNodeViewRenderer,
} from "@tiptap/react";
import { createContext, use } from "react";
import { ink } from "@/lib/palette";
import type { QuoteAttrs } from "@/stores/noteInbox";
import type { Annotation, BBox } from "@/types/library";

export const QuoteContext = createContext<{
  /** Null until the paper's highlights have loaded. */
  annotations: Annotation[] | null;
  /** Null where there is no PDF to open. */
  open: ((quote: string, page: number, boxes: BBox[]) => void) | null;
} | null>(null);

const asMarkdown = ({ quote, page }: QuoteAttrs) =>
  `${quote
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n")} (page ${page})`;

function QuoteView({ node }: ReactNodeViewProps) {
  const q = node.attrs as QuoteAttrs;
  const here = use(QuoteContext);
  const live = here?.annotations?.find((a) => a.id === q.annotationId);
  const gone = q.annotationId !== null && !!here?.annotations && !live;
  const boxes = live?.bboxes?.length ? live.bboxes : q.boxes;
  return (
    <NodeViewWrapper as="figure" className="note-quote" data-paper-quote="">
      <button
        type="button"
        contentEditable={false}
        disabled={!here?.open || !boxes.length}
        className="flex w-full gap-2.5 rounded-sm px-2 py-1.5 text-left hover:bg-hover disabled:hover:bg-transparent"
        onClick={() => here?.open?.(q.quote, q.page, boxes)}
        title={boxes.length ? "Show this passage in the PDF" : undefined}
      >
        <span
          className="w-1 shrink-0 rounded-full"
          style={{ background: ink(live?.color ?? q.color) }}
        />
        <span className="min-w-0">
          <span className="quote block text-ui text-ink">{q.quote}</span>
          <span className="text-caption text-muted">
            Page {q.page}
            {gone && " · its highlight was deleted"}
          </span>
        </span>
      </button>
    </NodeViewWrapper>
  );
}

const attr = (name: string, fallback: unknown, json = false) => ({
  default: fallback,
  parseHTML: (el: HTMLElement) => {
    const raw = el.getAttribute(`data-${name}`);
    if (raw === null) return fallback;
    return json ? JSON.parse(raw) : raw;
  },
  renderHTML: (attrs: Record<string, unknown>) => {
    const key = name.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
    const value = attrs[key];
    return value === null || value === undefined
      ? {}
      : { [`data-${name}`]: json ? JSON.stringify(value) : String(value) };
  },
});

/** A passage of the paper, kept with its page and boxes so it can open the PDF there. */
export const QuoteBlock = Node.create({
  name: "paperQuote",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes: () => ({
    annotationId: attr("annotation-id", null),
    quote: attr("quote", ""),
    page: { ...attr("page", 1), parseHTML: (el: HTMLElement) => Number(el.dataset.page) || 1 },
    color: attr("color", "yellow"),
    boxes: attr("boxes", [], true),
  }),
  parseHTML: () => [{ tag: "figure[data-paper-quote]" }],
  renderHTML: ({ HTMLAttributes, node }) => [
    "figure",
    mergeAttributes({ "data-paper-quote": "" }, HTMLAttributes),
    `${node.attrs.quote} (page ${node.attrs.page})`,
  ],
  renderMarkdown: (node) => asMarkdown(node.attrs as QuoteAttrs),
  renderText: ({ node }) => asMarkdown(node.attrs as QuoteAttrs),
  addNodeView() {
    return ReactNodeViewRenderer(QuoteView);
  },
});

"use client";

import { PluginKey } from "@tiptap/pm/state";
import {
  mergeAttributes,
  Node,
  NodeViewWrapper,
  type ReactNodeViewProps,
  ReactNodeViewRenderer,
} from "@tiptap/react";
import Suggestion from "@tiptap/suggestion";
import { createContext, use } from "react";
import { type Choice, menuRender } from "./suggest";

export interface Topic {
  id: string;
  label: string;
}

export const TopicContext = createContext<{
  /** Ids on the map shown now; null while there is no map. */
  known: ReadonlySet<string> | null;
  open: ((id: string) => void) | null;
}>({ known: null, open: null });

const MOST = 8;

/** Topics whose label holds the query, those starting with it first. */
export function matchTopics(topics: Topic[], query: string): Topic[] {
  const q = query.trim().toLowerCase();
  const hits = topics.filter((t) => t.label.toLowerCase().includes(q));
  const starts = (t: Topic) => (t.label.toLowerCase().startsWith(q) ? 0 : 1);
  return hits.sort((a, b) => starts(a) - starts(b)).slice(0, MOST);
}

function TopicView({ node }: ReactNodeViewProps) {
  const { id, label } = node.attrs as Topic;
  const { known, open } = use(TopicContext);
  const gone = known !== null && !known.has(id);
  return (
    <NodeViewWrapper as="span" className="note-topic" data-topic-id={id}>
      <button
        type="button"
        contentEditable={false}
        disabled={!open || gone}
        title={gone ? "This topic is not on the map now" : "Show this topic on the map"}
        onClick={() => open?.(id)}
      >
        @{label}
      </button>
    </NodeViewWrapper>
  );
}

const data = (name: string) => ({
  default: "",
  parseHTML: (el: HTMLElement) => el.getAttribute(`data-${name}`) ?? "",
  renderHTML: (attrs: Record<string, unknown>) => ({ [`data-${name}`]: String(attrs[name] ?? "") }),
});

/** A link to a topic on the paper's map, typed with `@`; it keeps a copy of the label in case the topic goes. */
export const topicLinks = (getTopics: () => Topic[]) =>
  Node.create({
    name: "topicLink",
    group: "inline",
    inline: true,
    atom: true,
    selectable: true,
    addAttributes: () => ({ id: data("id"), label: data("label") }),
    parseHTML: () => [{ tag: "span[data-topic]" }],
    renderHTML: ({ node, HTMLAttributes }) => [
      "span",
      mergeAttributes({ "data-topic": "" }, HTMLAttributes),
      `@${node.attrs.label}`,
    ],
    renderText: ({ node }) => `@${node.attrs.label}`,
    renderMarkdown: (node) => `@${node.attrs?.label ?? ""}`,
    addNodeView() {
      return ReactNodeViewRenderer(TopicView);
    },
    addProseMirrorPlugins() {
      return [
        Suggestion<Choice>({
          editor: this.editor,
          pluginKey: new PluginKey("topics"),
          char: "@",
          items: ({ query }) =>
            matchTopics(getTopics(), query).map((t) => ({ key: t.id, title: t.label })),
          command: ({ editor, range, props }) =>
            editor
              .chain()
              .focus()
              .insertContentAt(range, [
                { type: "topicLink", attrs: { id: props.key, label: props.title } },
                { type: "text", text: " " },
              ])
              .run(),
          render: menuRender<Choice>("Topics on the map", "No topic on the map matches."),
        }),
      ];
    },
  });

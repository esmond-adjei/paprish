import Image from "@tiptap/extension-image";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Mathematics } from "@tiptap/extension-mathematics";
import { TableKit } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extensions";
import { Markdown } from "@tiptap/markdown";
import { type Editor, InputRule } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { API } from "@/lib/api";
import { BlockFlash } from "./flash";
import { QuoteBlock } from "./QuoteBlock";
import { SlashCommands } from "./slash";
import { type Topic, topicLinks } from "./topics";

// $x$ as in the chat; a space just inside either $ leaves prices as text.
const INLINE_MATH = /(?:^|[^$\w])\$([^\s$](?:[^$\n]*[^\s$])?)\$$/;

/** Puts a maths node's source back as text, cursor at its end, so typing the closing `$` remakes it. */
function editSource(
  editor: Editor | null,
  pos: number,
  size: number,
  source: string,
  block: boolean,
) {
  if (!editor) return;
  const text = { type: "text", text: source };
  editor
    .chain()
    .focus()
    .insertContentAt(
      { from: pos, to: pos + size },
      block ? { type: "paragraph", content: [text] } : text,
    )
    .setTextSelection(pos + source.length + (block ? 1 : 0))
    .run();
}

// The document keeps a picture's API path; the page draws it from wherever the API is.
const NoteImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      src: {
        default: null,
        parseHTML: (el) => {
          const src = el.getAttribute("src");
          return src?.startsWith(API) ? src.slice(API.length) : src;
        },
        renderHTML: (attrs) => ({
          src:
            typeof attrs.src === "string" && attrs.src.startsWith("/")
              ? `${API}${attrs.src}`
              : attrs.src,
        }),
      },
    };
  },
});

export function noteExtensions(getEditor: () => Editor | null, getTopics: () => Topic[]) {
  return [
    NoteImage,
    StarterKit.configure({
      link: { openOnClick: false, autolink: true },
      undoRedo: { depth: 200 },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: false } }),
    Mathematics.configure({
      katexOptions: { throwOnError: false },
      inlineOptions: {
        onClick: (node, pos) =>
          editSource(getEditor(), pos, node.nodeSize, `$${node.attrs.latex}`, false),
      },
      blockOptions: {
        onClick: (node, pos) =>
          editSource(getEditor(), pos, node.nodeSize, `$$$${node.attrs.latex}$$`, true),
      },
    }).extend({
      addInputRules() {
        return [
          new InputRule({
            find: INLINE_MATH,
            handler: ({ state, range, match }) => {
              const latex = match[1];
              const type = state.schema.nodes.inlineMath;
              if (!latex || !type) return;
              const start = range.from + match[0].indexOf("$");
              state.tr.replaceWith(start, range.to, type.create({ latex }));
            },
          }),
        ];
      },
    }),
    Placeholder.configure({
      placeholder: ({ editor }) =>
        editor.isEmpty
          ? "Write about the paper. Type / for headings, lists, maths and more."
          : "Type / for blocks",
    }),
    Markdown,
    QuoteBlock,
    SlashCommands,
    topicLinks(getTopics),
    BlockFlash,
  ];
}

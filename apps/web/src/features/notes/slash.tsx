"use client";

import { PluginKey } from "@tiptap/pm/state";
import { type ChainedCommands, Extension } from "@tiptap/react";
import Suggestion from "@tiptap/suggestion";
import {
  Code,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Pilcrow,
  Sigma,
  Table,
  TextQuote,
} from "lucide-react";
import { type Choice, menuRender } from "./suggest";

interface Block extends Choice {
  run: (chain: ChainedCommands) => ChainedCommands;
}

const BLOCKS: Block[] = (
  [
    { title: "Text", hint: "", icon: Pilcrow, run: (c) => c.setParagraph() },
    { title: "Heading 1", hint: "#", icon: Heading1, run: (c) => c.setHeading({ level: 1 }) },
    { title: "Heading 2", hint: "##", icon: Heading2, run: (c) => c.setHeading({ level: 2 }) },
    { title: "Heading 3", hint: "###", icon: Heading3, run: (c) => c.setHeading({ level: 3 }) },
    { title: "Bulleted list", hint: "-", icon: List, run: (c) => c.toggleBulletList() },
    { title: "Numbered list", hint: "1.", icon: ListOrdered, run: (c) => c.toggleOrderedList() },
    { title: "Checklist", hint: "[ ]", icon: ListChecks, run: (c) => c.toggleTaskList() },
    { title: "Quote", hint: ">", icon: TextQuote, run: (c) => c.toggleBlockquote() },
    { title: "Code", hint: "```", icon: Code, run: (c) => c.toggleCodeBlock() },
    {
      title: "Table",
      hint: "",
      icon: Table,
      run: (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
    },
    // Typing the closing $$$ turns the LaTeX into maths.
    { title: "Maths", hint: "$$$", icon: Sigma, run: (c) => c.setParagraph().insertContent("$$$") },
    { title: "Divider", hint: "---", icon: Minus, run: (c) => c.setHorizontalRule() },
  ] satisfies Omit<Block, "key">[]
).map((b) => ({ ...b, key: b.title }));

/** The `/` menu of blocks. */
export const SlashCommands = Extension.create({
  name: "slashCommands",
  addProseMirrorPlugins() {
    return [
      Suggestion<Block>({
        editor: this.editor,
        pluginKey: new PluginKey("slash"),
        char: "/",
        items: ({ query }) =>
          BLOCKS.filter((b) => b.title.toLowerCase().includes(query.toLowerCase())),
        command: ({ editor, range, props }) =>
          props.run(editor.chain().focus().deleteRange(range)).run(),
        render: menuRender<Block>("Blocks", "No block matches."),
      }),
    ];
  },
});

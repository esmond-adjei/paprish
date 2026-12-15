"use client";

import { type ChainedCommands, type Editor, Extension } from "@tiptap/react";
import Suggestion, { type SuggestionProps } from "@tiptap/suggestion";
import {
  Code,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListChecks,
  ListOrdered,
  type LucideIcon,
  Minus,
  Pilcrow,
  Sigma,
  Table,
  TextQuote,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { create } from "zustand";
import { Floating } from "@/components/Floating";

interface Block {
  title: string;
  hint: string;
  icon: LucideIcon;
  run: (chain: ChainedCommands) => ChainedCommands;
}

const BLOCKS: Block[] = [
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
];

type Open = Pick<SuggestionProps<Block>, "items" | "command" | "clientRect" | "editor">;

const useSlash = create<{ open: Open | null; index: number }>(() => ({ open: null, index: 0 }));

const pick = (event: KeyboardEvent) => {
  const { open, index } = useSlash.getState();
  if (!open?.items.length) return false;
  const n = open.items.length;
  if (event.key === "ArrowDown") useSlash.setState({ index: (index + 1) % n });
  else if (event.key === "ArrowUp") useSlash.setState({ index: (index - 1 + n) % n });
  else if (event.key === "Enter" || event.key === "Tab") {
    const block = open.items[index];
    if (block) open.command(block);
  } else return false;
  return true;
};

/** The `/` menu of blocks. */
export const SlashCommands = Extension.create({
  name: "slashCommands",
  addProseMirrorPlugins() {
    return [
      Suggestion<Block>({
        editor: this.editor,
        char: "/",
        items: ({ query }) =>
          BLOCKS.filter((b) => b.title.toLowerCase().includes(query.toLowerCase())),
        command: ({ editor, range, props }) =>
          props.run(editor.chain().focus().deleteRange(range)).run(),
        render: () => ({
          onStart: (p) => useSlash.setState({ open: p, index: 0 }),
          onUpdate: (p) => useSlash.setState({ open: p, index: 0 }),
          onKeyDown: ({ event }) => {
            if (event.key !== "Escape") return pick(event);
            useSlash.setState({ open: null });
            return true;
          },
          onExit: () => useSlash.setState({ open: null }),
        }),
      }),
    ];
  },
});

const WIDTH = 240;

export function SlashMenu({ editor }: { editor: Editor | null }) {
  const open = useSlash((s) => (s.open?.editor === editor ? s.open : null));
  const index = useSlash((s) => s.index);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }, [index]);
  const rect = open?.clientRect?.();
  if (!open || !rect) return null;
  return (
    <Floating
      at={{ x: rect.left + WIDTH / 2, y: rect.bottom }}
      width={WIDTH}
      onMouseDown={(e) => e.preventDefault()}
    >
      {open.items.length ? (
        <div ref={list} role="listbox" aria-label="Blocks" className="max-h-72 overflow-y-auto p-1">
          {open.items.map((b, i) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the editor keeps focus and its keys move through the list
            <div
              key={b.title}
              role="option"
              tabIndex={-1}
              aria-selected={i === index}
              className="flex h-row cursor-default items-center gap-2 rounded-sm px-2 text-ui text-ink aria-selected:bg-hover"
              onMouseEnter={() => useSlash.setState({ index: i })}
              onClick={() => open.command(b)}
            >
              <b.icon className="size-4 text-icon" strokeWidth={1.75} />
              <span className="flex-1">{b.title}</span>
              {b.hint && <kbd className="text-caption text-muted">{b.hint}</kbd>}
            </div>
          ))}
        </div>
      ) : (
        <p className="px-3 py-2 text-caption text-muted">No block matches.</p>
      )}
    </Floating>
  );
}

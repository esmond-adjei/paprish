"use client";

import type { Editor } from "@tiptap/react";
import type { SuggestionOptions, SuggestionProps } from "@tiptap/suggestion";
import type { LucideIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { create } from "zustand";
import { Floating } from "@/components/Floating";

export interface Choice {
  key: string;
  title: string;
  hint?: string;
  icon?: LucideIcon;
}

interface Open {
  items: Choice[];
  command: (choice: Choice) => void;
  clientRect: SuggestionProps<Choice>["clientRect"];
  editor: Editor;
  label: string;
  empty: string;
}

/** The one suggestion menu open in any notebook: the `/` blocks or the `@` topics. */
const useMenu = create<{ open: Open | null; index: number }>(() => ({ open: null, index: 0 }));

const pick = (event: KeyboardEvent) => {
  const { open, index } = useMenu.getState();
  if (!open?.items.length) return false;
  const n = open.items.length;
  if (event.key === "ArrowDown") useMenu.setState({ index: (index + 1) % n });
  else if (event.key === "ArrowUp") useMenu.setState({ index: (index - 1 + n) % n });
  else if (event.key === "Enter" || event.key === "Tab") {
    const choice = open.items[index];
    if (choice) open.command(choice);
  } else return false;
  return true;
};

/** Suggestion's render hooks, showing its items in the shared menu. */
export function menuRender<T extends Choice>(
  label: string,
  empty: string,
): NonNullable<SuggestionOptions<T>["render"]> {
  const show = (p: SuggestionProps<T>) =>
    useMenu.setState({
      index: 0,
      open: {
        items: p.items,
        command: (c) => p.command(c as T),
        clientRect: p.clientRect,
        editor: p.editor,
        label,
        empty,
      },
    });
  return () => ({
    onStart: show,
    onUpdate: show,
    onKeyDown: ({ event }) => {
      if (event.key !== "Escape") return pick(event);
      useMenu.setState({ open: null });
      return true;
    },
    onExit: () => useMenu.setState({ open: null }),
  });
}

const WIDTH = 240;

export function SuggestMenu({ editor }: { editor: Editor | null }) {
  const open = useMenu((s) => (s.open?.editor === editor ? s.open : null));
  const index = useMenu((s) => s.index);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }, [index]);
  const rect = open?.clientRect?.();
  if (!open || !rect) return null;
  return (
    <Floating
      at={{ x: rect.left + WIDTH / 2, y: rect.bottom }}
      above={rect.top}
      width={WIDTH}
      onMouseDown={(e) => e.preventDefault()}
    >
      {open.items.length ? (
        <div
          ref={list}
          role="listbox"
          aria-label={open.label}
          className="max-h-72 overflow-y-auto p-1"
        >
          {open.items.map((c, i) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the editor keeps focus and its keys move through the list
            <div
              key={c.key}
              role="option"
              tabIndex={-1}
              aria-selected={i === index}
              className="flex h-row cursor-default items-center gap-2 rounded-sm px-2 text-ui text-ink aria-selected:bg-hover"
              onMouseEnter={() => useMenu.setState({ index: i })}
              onClick={() => open.command(c)}
            >
              {c.icon && <c.icon className="size-4 shrink-0 text-icon" strokeWidth={1.75} />}
              <span className="min-w-0 flex-1 truncate">{c.title}</span>
              {c.hint && <kbd className="text-caption text-muted">{c.hint}</kbd>}
            </div>
          ))}
        </div>
      ) : (
        <p className="px-3 py-2 text-caption text-muted">{open.empty}</p>
      )}
    </Floating>
  );
}

"use client";

import { ChevronDown, Pencil } from "lucide-react";
import { type CSSProperties, useRef, useState } from "react";
import { IconButton } from "@/components/ui/IconButton";
import { Spinner } from "@/components/ui/Loading";
import type { ChatThread } from "@/types/library";

const ANCHOR = { "--anchor": "--chat-list" } as CSSProperties;

const when = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** The open conversation's name; opens the list of the paper's conversations. */
export function ChatList({
  threads,
  current,
  onPick,
  onOpen,
  onRename,
}: {
  threads: ChatThread[] | null;
  current: string | null;
  onPick: (id: string) => void;
  onOpen: () => void;
  onRename: (id: string, title: string) => void;
}) {
  const pop = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const title = threads?.find((t) => t.id === current)?.title ?? "New conversation";
  return (
    <>
      <button
        type="button"
        popoverTarget="chat-list"
        aria-haspopup="dialog"
        className="tooltip-anchor flex h-control min-w-0 items-center gap-1 px-2 text-ui text-ink hover:bg-hover"
        style={ANCHOR}
      >
        <span className="truncate">{title}</span>
        <ChevronDown className="size-4 shrink-0 text-icon" strokeWidth={1.75} aria-hidden />
      </button>
      <div
        ref={pop}
        id="chat-list"
        popover="auto"
        role="dialog"
        aria-label="Conversations"
        data-align="start"
        style={ANCHOR}
        className="anchored max-h-96 w-72 overflow-y-auto rounded-md border border-line-strong bg-surface py-1"
        onToggle={(e) => {
          if ((e.nativeEvent as ToggleEvent).newState === "open") onOpen();
        }}
      >
        {!threads?.length ? (
          <p className="px-3 py-2 text-ui text-muted">No conversations yet.</p>
        ) : (
          <ul>
            {threads.map((t) =>
              editing === t.id ? (
                <li key={t.id} className="px-2 py-1">
                  <input
                    autoFocus
                    defaultValue={t.title}
                    maxLength={200}
                    aria-label="Conversation name"
                    className="h-control w-full border border-accent bg-surface px-2 text-ui text-ink outline-none"
                    onFocus={(e) => e.currentTarget.select()}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.preventDefault();
                        e.stopPropagation();
                        setEditing(null);
                      } else if (e.key === "Enter") {
                        const title = e.currentTarget.value.trim();
                        if (title && title !== t.title) onRename(t.id, title);
                        setEditing(null);
                      }
                    }}
                    onBlur={() => setEditing(null)}
                  />
                </li>
              ) : (
                <li key={t.id} className="group/row flex items-center hover:bg-hover">
                  <button
                    type="button"
                    aria-current={t.id === current || undefined}
                    className="flex min-h-control min-w-0 flex-1 items-center gap-2.5 py-1.5 pl-3 text-left text-ui text-ink aria-current:font-medium"
                    onClick={() => {
                      pop.current?.hidePopover();
                      onPick(t.id);
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate">{t.title}</span>
                    {t.writing ? (
                      <Spinner label="Answering" className="size-3.5" />
                    ) : (
                      <span className="shrink-0 text-caption text-muted">{when(t.updated_at)}</span>
                    )}
                  </button>
                  <IconButton
                    icon={Pencil}
                    size="sm"
                    label={`Rename ${t.title}`}
                    className="mx-1 opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100"
                    onClick={() => setEditing(t.id)}
                  />
                </li>
              ),
            )}
          </ul>
        )}
      </div>
    </>
  );
}

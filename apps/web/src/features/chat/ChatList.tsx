"use client";

import { ChevronDown } from "lucide-react";
import { type CSSProperties, useRef } from "react";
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
}: {
  threads: ChatThread[] | null;
  current: string | null;
  onPick: (id: string) => void;
  onOpen: () => void;
}) {
  const pop = useRef<HTMLDivElement>(null);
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
        className="anchored max-h-96 w-72 overflow-y-auto border border-line-strong bg-surface py-1"
        onToggle={(e) => {
          if ((e.nativeEvent as ToggleEvent).newState === "open") onOpen();
        }}
      >
        {!threads?.length ? (
          <p className="px-3 py-2 text-ui text-muted">No conversations yet.</p>
        ) : (
          <ul>
            {threads.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  aria-current={t.id === current || undefined}
                  className="flex min-h-control w-full items-center gap-2.5 px-3 py-1.5 text-left text-ui text-ink hover:bg-hover aria-current:bg-selected"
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
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

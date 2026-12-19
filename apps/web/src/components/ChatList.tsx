"use client";

import { ChevronDown, Pencil, Trash2 } from "lucide-react";
import { type CSSProperties, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Spinner } from "@/components/ui/Loading";

type Thread = { id: string; title: string; updated_at: string; writing?: boolean };

const when = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** The open conversation's name; opens the list of the others. */
export function ChatList({
  threads,
  current,
  onPick,
  onOpen,
  onRename,
  onDelete,
}: {
  threads: Thread[] | null;
  current: string | null;
  onPick: (id: string) => void;
  onOpen: () => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
}) {
  const pop = useRef<HTMLDivElement>(null);
  // Unique, as the paper's chat and the library's can both be open.
  const list = `chat-list-${useId().replace(/[^\w-]/g, "")}`;
  const anchor = { "--anchor": `--${list}` } as CSSProperties;
  const [editing, setEditing] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const open = threads?.find((t) => t.id === current);
  const title = open?.title ?? "New conversation";
  // The list only opens when there is another conversation to switch to.
  const others = (threads?.length ?? 0) + (current === null ? 1 : 0) > 1;
  if (naming && open)
    return (
      <input
        ref={(el) => el?.focus()}
        defaultValue={open.title}
        maxLength={200}
        aria-label="Conversation name"
        className="h-control w-full min-w-0 rounded-sm border border-accent bg-surface px-2 text-ui text-ink outline-none"
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            setNaming(false);
          } else if (e.key === "Enter") e.currentTarget.blur();
        }}
        onBlur={(e) => {
          const next = e.currentTarget.value.trim();
          if (next && next !== open.title) onRename(open.id, next);
          setNaming(false);
        }}
      />
    );
  const rename = open ? () => setNaming(true) : undefined;
  if (!others)
    return (
      // biome-ignore lint/a11y/noStaticElementInteractions: a shortcut; the list's rename button is the keyboard way
      <span
        title={open ? "Double-click to rename" : undefined}
        className="flex h-control min-w-0 items-center px-2 text-ui text-ink fade-end"
        onDoubleClick={rename}
      >
        {title}
      </span>
    );
  return (
    <>
      <button
        type="button"
        popoverTarget={list}
        aria-haspopup="dialog"
        title={open ? "Double-click to rename" : undefined}
        onDoubleClick={() => {
          pop.current?.hidePopover();
          rename?.();
        }}
        className="tooltip-anchor flex h-control min-w-0 items-center gap-1 rounded-sm px-2 text-ui text-ink hover:bg-hover"
        style={anchor}
      >
        <span className="fade-end">{title}</span>
        <ChevronDown className="size-4 shrink-0 text-icon" strokeWidth={1.75} aria-hidden />
      </button>
      <div
        ref={pop}
        id={list}
        popover="auto"
        role="dialog"
        aria-label="Conversations"
        data-align="start"
        style={anchor}
        className="anchored max-h-96 w-72 overflow-y-auto rounded-md border border-line-strong bg-surface py-1"
        onToggle={(e) => {
          if ((e.nativeEvent as ToggleEvent).newState === "open") onOpen();
          else setAsking(null);
        }}
      >
        <ul>
          {(threads ?? []).map((t) =>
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
            ) : asking === t.id ? (
              <li key={t.id} className="flex min-h-control items-center gap-1 py-1 pr-1 pl-3">
                <span className="min-w-0 flex-1 text-ui text-ink fade-end">Delete {t.title}?</span>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    setAsking(null);
                    onDelete(t.id);
                  }}
                >
                  Delete
                </Button>
                <Button variant="ghost" size="sm" autoFocus onClick={() => setAsking(null)}>
                  Keep
                </Button>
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
                  <span className="min-w-0 flex-1 fade-end">{t.title}</span>
                  {t.writing ? (
                    <Spinner label="Answering" />
                  ) : (
                    <span className="shrink-0 text-caption text-muted">{when(t.updated_at)}</span>
                  )}
                </button>
                <IconButton
                  icon={Pencil}
                  size="sm"
                  label={`Rename ${t.title}`}
                  className="ml-1 opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100"
                  onClick={() => setEditing(t.id)}
                />
                <IconButton
                  icon={Trash2}
                  size="sm"
                  danger
                  label={`Delete ${t.title}`}
                  className="mr-1 opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100"
                  onClick={() => setAsking(t.id)}
                />
              </li>
            ),
          )}
        </ul>
      </div>
    </>
  );
}

"use client";

import { X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { type Thought, useFocus } from "@/stores/focus";
import { useNoteInbox } from "@/stores/noteInbox";

const NONE: Thought[] = [];

export const useThoughts = (paperId: string) => useFocus((s) => s.thoughts[paperId] ?? NONE);

const line = (t: Thought) => `- ${t.text}${t.page ? ` (p. ${t.page})` : ""}`;

/** Thoughts saved while reading, to send to the paper's notes or delete. */
export function Thoughts({ paperId }: { paperId: string }) {
  const thoughts = useThoughts(paperId);
  if (!thoughts.length) return null;
  const { drop } = useFocus.getState();
  return (
    <div className="mt-3 border-t border-line pt-2">
      <ul aria-label="Saved thoughts" className="max-h-40 overflow-y-auto">
        {thoughts.map((t) => (
          <li key={t.id} className="flex items-start gap-1">
            <span className="min-w-0 flex-1 py-0.5 text-ink wrap-anywhere">{t.text}</span>
            <IconButton
              icon={X}
              size="sm"
              label="Delete thought"
              onClick={() => drop(paperId, t.id)}
            />
          </li>
        ))}
      </ul>
      <Button
        size="sm"
        className="mt-2 w-full"
        onClick={(e) => {
          useNoteInbox.getState().send(paperId, { markdown: thoughts.map(line).join("\n") });
          drop(paperId);
          e.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
        }}
      >
        Add to notes
      </Button>
    </div>
  );
}

/** Takes over the bar for one line of typing. */
export function ThoughtInput({
  prompt,
  onKeep,
  onClose,
}: {
  prompt: string;
  onKeep: (text: string) => void;
  onClose: () => void;
}) {
  return (
    <form
      className="flex min-w-0 flex-1 items-center gap-2 px-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        const text = String(new FormData(e.currentTarget).get("thought") ?? "").trim();
        if (text) onKeep(text);
        onClose();
      }}
    >
      <input
        ref={(el) => el?.focus()}
        name="thought"
        aria-label={prompt}
        placeholder={prompt}
        autoComplete="off"
        maxLength={500}
        className="h-5 min-w-0 flex-1 bg-transparent text-caption text-ink outline-none placeholder:text-muted"
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          e.currentTarget.value = "";
          onClose();
        }}
        onBlur={(e) => {
          // Clicking away keeps what was typed.
          if (e.currentTarget.value.trim()) e.currentTarget.form?.requestSubmit();
          else onClose();
        }}
      />
      <span className="shrink-0 @max-[420px]:hidden">Enter to keep, Esc to drop</span>
    </form>
  );
}

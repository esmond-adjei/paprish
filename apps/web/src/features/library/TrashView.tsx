"use client";

import { Trash2, Undo2 } from "lucide-react";
import { useState } from "react";
import { Dialog } from "@/components/Dialog";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconButton } from "@/components/ui/IconButton";
import { api, explain } from "@/lib/api";
import { paperMeta } from "@/lib/describe";
import { notify } from "@/stores/notices";
import { useTrash } from "@/stores/trash";
import type { PaperRecord } from "@/types/library";
import { ago } from "./NotesView";
import { Sheet } from "./Sheet";

/** Deleted papers, with everything made in them, until they are deleted for good. */
export function TrashView({
  trash,
  papers,
  onChanged,
}: {
  trash: PaperRecord[] | null;
  papers: PaperRecord[];
  onChanged: () => void;
}) {
  const [asking, setAsking] = useState<PaperRecord | "all" | null>(null);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const count = trash?.length ?? 0;

  const restore = async (p: PaperRecord) => {
    setBusy((was) => new Set([...was, p.id]));
    if (await useTrash.getState().restore([p.id])) notify({ text: `Restored ${p.title}` });
    setBusy((was) => new Set([...was].filter((id) => id !== p.id)));
    onChanged();
  };
  const purge = async () => {
    const what = asking;
    setAsking(null);
    if (!what) return;
    try {
      await (what === "all" ? api.emptyTrash() : api.purge(what.id));
    } catch (e) {
      notify({ text: `Could not delete: ${explain(e)}` });
    }
    onChanged();
  };

  return (
    <main aria-label="Trash" className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-gutter">
        <Trash2 className="size-4.5 shrink-0 text-icon" strokeWidth={1.75} aria-hidden />
        <h1 className="font-sans text-title font-medium text-ink">Trash</h1>
        <span className="font-mono text-caption text-muted tabular-nums">{count || ""}</span>
        <span className="flex-1" />
        {count > 0 && (
          <Button variant="danger" size="sm" onClick={() => setAsking("all")}>
            Empty Trash
          </Button>
        )}
      </div>
      <div className="no-hscrollbar min-h-0 flex-1 overflow-y-auto">
        {trash && !count && (
          <EmptyState icon={Trash2} title="Trash is empty">
            Deleted papers wait here with their highlights, notes and chats until you empty it.
          </EmptyState>
        )}
        <ul>
          {trash?.map((p) => {
            const into = papers.find((x) => x.id === p.merged_into);
            return (
              <li
                key={p.id}
                data-testid="trashed"
                aria-busy={busy.has(p.id) || undefined}
                className="group flex items-center gap-3 border-b border-line px-gutter py-2.5 transition-opacity hover:bg-hover aria-busy:opacity-50"
              >
                <Sheet
                  paper={p}
                  src={api.trashedThumbnailUrl(p.id)}
                  className="w-9 shrink-0 opacity-60 grayscale transition duration-200 group-focus-within:opacity-100 group-focus-within:grayscale-0 group-hover:opacity-100 group-hover:grayscale-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="fade-end text-reading text-ink" title={p.title}>
                    {p.title}
                  </p>
                  <p className="fade-end text-caption text-muted">
                    {p.merged_into
                      ? `Merged into ${into?.title === p.title ? "its other copy" : (into?.title ?? "another copy")} ${ago(p.deleted_at ?? "")}. Restoring takes them apart.`
                      : [paperMeta(p), `Deleted ${ago(p.deleted_at ?? "")}`]
                          .filter(Boolean)
                          .join(" · ")}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={Undo2}
                    disabled={busy.has(p.id)}
                    aria-label={`Restore ${p.title}`}
                    onClick={() => void restore(p)}
                  >
                    Restore
                  </Button>
                  <IconButton
                    icon={Trash2}
                    size="sm"
                    danger
                    label={`Delete ${p.title} for good`}
                    disabled={busy.has(p.id)}
                    onClick={() => setAsking(p)}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      {asking && (
        <Dialog
          title={asking === "all" ? "Empty Trash" : "Delete for good"}
          action={asking === "all" ? "Empty Trash" : "Delete"}
          danger
          onClose={() => setAsking(null)}
          onConfirm={() => void purge()}
        >
          {asking === "all"
            ? `${count === 1 ? "The paper" : `All ${count} papers`} in Trash will be deleted with the PDFs, highlights, notes and chats.`
            : `“${asking.title}” will be deleted with its PDF, highlights, notes and chats.`}{" "}
          This can't be undone.
        </Dialog>
      )}
    </main>
  );
}

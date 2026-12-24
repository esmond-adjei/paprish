"use client";

import { type ReactNode, useState } from "react";
import { Dialog, field } from "@/components/Dialog";
import { api, explain } from "@/lib/api";
import { useTrash } from "@/stores/trash";
import type { PaperRecord } from "@/types/library";

type Ask = { kind: "rename" | "rebuild" | "move"; papers: PaperRecord[] };
const NONE = "";

export interface PaperActions {
  rename: (p: PaperRecord) => void;
  /** Renames at once, for titles edited in place. */
  retitle: (p: PaperRecord, title: string) => void;
  /** Asks which folder the papers belong in. */
  move: (p: PaperRecord | PaperRecord[]) => void;
  /** Builds the first map at once; asks before replacing an existing one. */
  build: (p: PaperRecord) => void;
  /** Deletes at once, with a notice that can undo it. */
  remove: (p: PaperRecord | PaperRecord[]) => void;
  stop: (p: PaperRecord) => void;
  retry: (p: PaperRecord) => void;
  error: string | null;
  clearError: () => void;
  dialog: ReactNode;
}

/** Everything that can be done to a paper, with its questions, shared by the library and the paper page. */
export function usePaperActions(onDone: () => void, onDeleted: () => void = onDone): PaperActions {
  const [ask, setAsk] = useState<Ask | null>(null);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [folders, setFolders] = useState<string[]>([]);
  const [folder, setFolder] = useState(NONE);

  const run = async (work: Promise<unknown>) => {
    setAsk(null);
    setError(null);
    try {
      await work;
    } catch (e) {
      setError(explain(e));
    }
    onDone();
  };
  const open = (kind: Ask["kind"]) => (p: PaperRecord | PaperRecord[]) => {
    const papers = Array.isArray(p) ? p : [p];
    setTitle(papers[0]?.title ?? "");
    setAsk({ kind, papers });
  };
  const only = ask?.papers[0];
  const many = (ask?.papers.length ?? 0) > 1;
  const moveAll = async (papers: PaperRecord[], to: string[]) => {
    const results = await Promise.allSettled(papers.map((p) => api.move(p.id, to)));
    const failed = results.filter((r) => r.status === "rejected");
    if (!failed[0]) return;
    if (papers.length === 1) throw failed[0].reason;
    throw new Error(
      `Couldn't move ${failed.length} of ${papers.length} papers: ${explain(failed[0].reason)}`,
    );
  };

  let dialog: ReactNode = null;
  if (ask?.kind === "rename" && only)
    dialog = (
      <Dialog
        title="Rename paper"
        action="Rename"
        onClose={() => setAsk(null)}
        onConfirm={() => title.trim() && run(api.rename(only.id, title.trim()))}
      >
        <input
          className={field}
          aria-label="Title"
          value={title}
          maxLength={500}
          onChange={(e) => setTitle(e.target.value)}
        />
      </Dialog>
    );
  if (ask?.kind === "move" && only)
    dialog = (
      <Dialog
        title={many ? `Move ${ask.papers.length} papers to a folder` : "Move to folder"}
        action="Move"
        onClose={() => setAsk(null)}
        onConfirm={() => run(moveAll(ask.papers, folder === NONE ? [] : [folder]))}
      >
        <select
          className={field}
          aria-label="Folder"
          value={folder}
          onChange={(e) => setFolder(e.target.value)}
        >
          <option value={NONE}>Library (no folder)</option>
          {folders.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
        {!many && (only.collections?.length ?? 0) > 1 && (
          <p className="mt-2 text-muted">
            It is in {only.collections?.length} folders now; moving puts it in just this one.
          </p>
        )}
      </Dialog>
    );
  if (ask?.kind === "rebuild" && only)
    dialog = (
      <Dialog
        title="Build a new map"
        action="Build"
        onClose={() => setAsk(null)}
        onConfirm={() => run(api.buildMap(only.id))}
      >
        Building a new map can take several minutes. Your highlights are kept, and the current map
        is saved as an earlier version.
      </Dialog>
    );
  return {
    rename: open("rename"),
    retitle: (p, title) => run(api.rename(p.id, title)),
    move: (p) => {
      const papers = Array.isArray(p) ? p : [p];
      setFolder(papers.length === 1 ? (papers[0]?.collections?.[0] ?? NONE) : NONE);
      setAsk({ kind: "move", papers });
      api.folders().then(setFolders, () => setFolders([]));
    },
    build: (p) => (p.graph_version ? open("rebuild")(p) : run(api.buildMap(p.id))),
    remove: (p) => {
      useTrash.getState().trash(Array.isArray(p) ? p : [p]);
      onDeleted();
    },
    stop: (p) => run(api.cancel(p.id)),
    retry: (p) => run(api.retry(p.id)),
    error,
    clearError: () => setError(null),
    dialog,
  };
}

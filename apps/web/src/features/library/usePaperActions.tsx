"use client";

import { type ReactNode, useState } from "react";
import { Dialog, field } from "@/components/Dialog";
import { api, explain } from "@/lib/api";
import type { PaperRecord } from "@/types/library";

type Ask = { kind: "rename" | "rebuild" | "delete" | "move"; papers: PaperRecord[] };
const NONE = "";

export interface PaperActions {
  rename: (p: PaperRecord) => void;
  /** Asks which folder the papers belong in. */
  move: (p: PaperRecord | PaperRecord[]) => void;
  /** Builds the first map at once; asks before replacing an existing one. */
  build: (p: PaperRecord) => void;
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

  const run = async (work: Promise<unknown>, then = onDone) => {
    setAsk(null);
    setError(null);
    try {
      await work;
      then();
    } catch (e) {
      setError(explain(e));
    }
  };
  const open = (kind: Ask["kind"]) => (p: PaperRecord | PaperRecord[]) => {
    const papers = Array.isArray(p) ? p : [p];
    setTitle(papers[0]?.title ?? "");
    setAsk({ kind, papers });
  };
  const only = ask?.papers[0];
  const many = (ask?.papers.length ?? 0) > 1;
  const each = (work: (p: PaperRecord) => Promise<unknown>) =>
    Promise.all((ask?.papers ?? []).map(work));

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
        onConfirm={() => run(each((p) => api.move(p.id, folder === NONE ? [] : [folder])))}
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
        The model reads the paper again, which can take several minutes. Your highlights stay, and
        the current map is kept as an earlier version.
      </Dialog>
    );
  if (ask?.kind === "delete" && only)
    dialog = (
      <Dialog
        title={many ? `Delete ${ask.papers.length} papers` : "Delete paper"}
        action="Delete"
        danger
        onClose={() => setAsk(null)}
        onConfirm={() =>
          run(
            each((p) => api.remove(p.id)),
            onDeleted,
          )
        }
      >
        This removes{" "}
        <b className="font-medium text-ink">{many ? `${ask.papers.length} papers` : only.title}</b>{" "}
        with {many ? "their" : "its"} PDF, maps, highlights and notes. It cannot be undone.
      </Dialog>
    );

  return {
    rename: open("rename"),
    move: (p) => {
      const papers = Array.isArray(p) ? p : [p];
      setFolder(papers.length === 1 ? (papers[0]?.collections?.[0] ?? NONE) : NONE);
      setAsk({ kind: "move", papers });
      api.folders().then(setFolders, () => setFolders([]));
    },
    build: (p) => (p.graph_version ? open("rebuild")(p) : run(api.buildMap(p.id))),
    remove: open("delete"),
    stop: (p) => run(api.cancel(p.id)),
    retry: (p) => run(api.retry(p.id)),
    error,
    clearError: () => setError(null),
    dialog,
  };
}

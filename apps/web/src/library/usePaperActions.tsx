"use client";

import { type ReactNode, useState } from "react";
import { api, explain } from "@/lib/api";
import type { PaperRecord } from "@/types/library";
import { Dialog, field } from "@/ui/Dialog";

type Ask = { kind: "rename" | "rebuild" | "delete"; paper: PaperRecord };

export interface PaperActions {
  rename: (p: PaperRecord) => void;
  /** Builds the first map at once; asks before replacing an existing one. */
  build: (p: PaperRecord) => void;
  remove: (p: PaperRecord) => void;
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
  const open = (kind: Ask["kind"]) => (paper: PaperRecord) => {
    setTitle(paper.title);
    setAsk({ kind, paper });
  };

  let dialog: ReactNode = null;
  if (ask?.kind === "rename")
    dialog = (
      <Dialog
        title="Rename paper"
        action="Rename"
        onClose={() => setAsk(null)}
        onConfirm={() => title.trim() && run(api.rename(ask.paper.id, title.trim()))}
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
  if (ask?.kind === "rebuild")
    dialog = (
      <Dialog
        title="Build a new map"
        action="Build"
        onClose={() => setAsk(null)}
        onConfirm={() => run(api.buildMap(ask.paper.id))}
      >
        The model reads the paper again, which can take several minutes. Your highlights stay, and
        the current map is kept as an earlier version.
      </Dialog>
    );
  if (ask?.kind === "delete")
    dialog = (
      <Dialog
        title="Delete paper"
        action="Delete"
        onClose={() => setAsk(null)}
        onConfirm={() => run(api.remove(ask.paper.id), onDeleted)}
      >
        This removes <b className="font-medium text-ink">{ask.paper.title}</b> with its PDF, maps,
        highlights and notes. It cannot be undone.
      </Dialog>
    );

  return {
    rename: open("rename"),
    build: (p) => (p.graph_version ? open("rebuild")(p) : run(api.buildMap(p.id))),
    remove: open("delete"),
    stop: (p) => run(api.cancel(p.id)),
    retry: (p) => run(api.retry(p.id)),
    error,
    clearError: () => setError(null),
    dialog,
  };
}

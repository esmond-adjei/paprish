import type { JSONContent } from "@tiptap/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, explain, explainRetrying, isAway } from "@/lib/api";
import { useNotebookDocs } from "@/stores/notebooks";
import { notify } from "@/stores/notices";

export type SaveState = "saved" | "saving" | "failed";

interface Draft {
  doc: JSONContent;
  text: string;
}

const PAUSE = 800;
const RETRY = 3000;
// Browsers drop a keepalive request over 64 KB.
const KEEPALIVE_MAX = 60_000;

/** A paper's notebook: loads it, saves edits after a pause, and reloads it when another window saved first. */
export function useNotebook(paperId: string) {
  // Bumped on each load, so the editor knows to show the document afresh.
  const [loaded, setLoaded] = useState<{ doc: JSONContent | null; key: number } | null>(null);
  const [state, setState] = useState<SaveState>("saved");
  const [problem, setProblem] = useState<string | null>(null);
  const version = useRef(0);
  const draft = useRef<Draft | null>(null);
  const timer = useRef(0);
  const busy = useRef(false);
  const open = useRef(false);

  const load = useCallback(
    async (alive: () => boolean = () => true) => {
      const note = await api.notebook(paperId);
      if (!alive()) return;
      version.current = note?.version ?? 0;
      useNotebookDocs.getState().put(paperId, note?.doc ?? null);
      setLoaded((l) => ({ doc: note?.doc ?? null, key: (l?.key ?? 0) + 1 }));
    },
    [paperId],
  );

  useEffect(() => {
    let alive = true;
    setLoaded(null);
    draft.current = null;
    load(() => alive).catch((e) => alive && setProblem(explain(e)));
    return () => {
      alive = false;
    };
  }, [load]);

  const save = useCallback(
    async (leaving = false) => {
      window.clearTimeout(timer.current);
      const next = draft.current;
      if (!next || busy.current) return;
      draft.current = null;
      busy.current = true;
      setState("saving");
      try {
        const body = { version: version.current, doc: next.doc, text: next.text };
        const keep =
          leaving && new TextEncoder().encode(JSON.stringify(body)).length < KEEPALIVE_MAX;
        version.current = (await api.saveNotebook(paperId, body, keep)).version;
        setProblem(null);
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          draft.current = null;
          notify({ text: explain(e) });
          await load().catch((err) => setProblem(explain(err)));
        } else {
          draft.current ??= next;
          setProblem(`Your notes aren't saved yet. ${explainRetrying(e)}`);
          busy.current = false;
          setState("failed");
          if (open.current && isAway(e)) {
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => void save(), RETRY);
          }
          return;
        }
      }
      busy.current = false;
      if (draft.current) void save(leaving);
      else setState("saved");
    },
    [paperId, load],
  );

  const change = useCallback(
    (doc: JSONContent, text: string) => {
      draft.current = { doc, text };
      useNotebookDocs.getState().put(paperId, doc);
      setState("saving");
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void save(), PAUSE);
    },
    [paperId, save],
  );

  useEffect(() => {
    open.current = true;
    const leave = () => void save(true);
    const hidden = () => document.visibilityState === "hidden" && leave();
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", hidden);
      open.current = false;
      leave();
    };
  }, [save]);

  return { loaded, state, problem, change, retry: () => void save() };
}

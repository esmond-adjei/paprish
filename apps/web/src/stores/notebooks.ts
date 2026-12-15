import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { api } from "@/lib/api";

interface DocNode {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
}

/** Each paper's notebook document as last loaded or edited; null when it has none. */
export const useNotebookDocs = create<{
  byPaper: Record<string, DocNode | null>;
  put: (paperId: string, doc: DocNode | null) => void;
}>((set) => ({
  byPaper: {},
  put: (paperId, doc) => set((s) => ({ byPaper: { ...s.byPaper, [paperId]: doc } })),
}));

/** For each topic linked with `@`, the top-level blocks of the notebook that link it. */
export function topicMentions(doc: DocNode | null | undefined): Map<string, number[]> {
  const found = new Map<string, number[]>();
  const walk = (node: DocNode, block: number) => {
    const id = node.type === "topicLink" ? node.attrs?.id : null;
    if (typeof id === "string" && id) {
      const blocks = found.get(id) ?? [];
      if (blocks.at(-1) !== block) blocks.push(block);
      found.set(id, blocks);
    }
    for (const kid of node.content ?? []) walk(kid, block);
  };
  for (const [i, block] of (doc?.content ?? []).entries()) walk(block, i);
  return found;
}

/** The topics a paper's notes link, loading the notebook if no panel has. */
export function useTopicMentions(paperId: string | undefined): Map<string, number[]> {
  const doc = useNotebookDocs((s) => (paperId ? s.byPaper[paperId] : undefined));
  useEffect(() => {
    if (!paperId || paperId in useNotebookDocs.getState().byPaper) return;
    let alive = true;
    api.notebook(paperId).then(
      (note) => alive && useNotebookDocs.getState().put(paperId, note?.doc ?? null),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [paperId]);
  return useMemo(() => topicMentions(doc), [doc]);
}

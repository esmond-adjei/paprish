import { useEffect } from "react";
import { create } from "zustand";
import { api, explain } from "@/lib/api";
import { useAsk } from "@/stores/ask";
import type { Annotation, AnnotationIn, AnnotationPatch } from "@/types/library";

const NONE: Annotation[] = [];

/** Each paper's highlights, shared by the PDF and the notebook. */
export const useAnnotationStore = create<{ byPaper: Record<string, Annotation[]> }>(() => ({
  byPaper: {},
}));

export const useAnnotationList = (paperId: string) =>
  useAnnotationStore((s) => s.byPaper[paperId] ?? NONE);

const update = (paperId: string, change: (list: Annotation[]) => Annotation[]) =>
  useAnnotationStore.setState((s) => ({
    byPaper: { ...s.byPaper, [paperId]: change(s.byPaper[paperId] ?? NONE) },
  }));

/** Comments typed but not saved yet, by highlight: one whose save failed is still there when its card opens again. */
export const unsaved = new Map<string, string>();

/** The reader's own highlights and notes on a paper, with chat answers kept as notes merged in. */
export function useAnnotations(paperId: string, onProblem: (problem: string | null) => void) {
  const list = useAnnotationList(paperId);

  useEffect(() => {
    let alive = true;
    api
      .annotations(paperId)
      .then((found) => alive && update(paperId, () => found))
      .catch((e) => alive && onProblem(explain(e)));
    return () => {
      alive = false;
    };
  }, [paperId, onProblem]);

  const kept = useAsk((s) => s.kept);
  useEffect(() => {
    const mine = kept.filter((a) => a.paper_id === paperId);
    if (mine.length)
      update(paperId, (all) => [...all, ...mine.filter((a) => !all.some((b) => b.id === a.id))]);
  }, [kept, paperId]);

  const saving = async <T>(work: () => Promise<T>): Promise<T | null> => {
    try {
      const out = await work();
      onProblem(null);
      return out;
    } catch (e) {
      onProblem(`That wasn't saved. ${explain(e)}`);
      return null;
    }
  };

  const add = (input: AnnotationIn) =>
    saving(async () => {
      const made = await api.annotate(paperId, input);
      update(paperId, (all) => [...all, made]);
      return made;
    });

  const edit = (id: string, patch: AnnotationPatch) =>
    saving(async () => {
      const changed = await api.editAnnotation(paperId, id, patch);
      if (unsaved.get(id) === patch.comment) unsaved.delete(id);
      update(paperId, (all) => all.map((a) => (a.id === id ? changed : a)));
    });

  const remove = (id: string) =>
    saving(async () => {
      await api.removeAnnotation(paperId, id);
      update(paperId, (all) => all.filter((a) => a.id !== id));
    });

  return { list, add, edit, remove };
}

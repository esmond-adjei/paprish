import { useEffect, useState } from "react";
import { api, explain } from "@/lib/api";
import { useAsk } from "@/stores/ask";
import type { Annotation, AnnotationIn, AnnotationPatch } from "@/types/library";

/** The reader's own highlights and notes on a paper, with chat answers kept as notes merged in. */
export function useAnnotations(paperId: string, onProblem: (problem: string | null) => void) {
  const [list, setList] = useState<Annotation[]>([]);

  useEffect(() => {
    let alive = true;
    api
      .annotations(paperId)
      .then((found) => alive && setList(found))
      .catch((e) => alive && onProblem(explain(e)));
    return () => {
      alive = false;
    };
  }, [paperId, onProblem]);

  const kept = useAsk((s) => s.kept);
  useEffect(() => {
    const mine = kept.filter((a) => a.paper_id === paperId);
    if (mine.length)
      setList((all) => [...all, ...mine.filter((a) => !all.some((b) => b.id === a.id))]);
  }, [kept, paperId]);

  const saving = async <T>(work: () => Promise<T>): Promise<T | null> => {
    try {
      const out = await work();
      onProblem(null);
      return out;
    } catch (e) {
      onProblem(`That was not saved. ${explain(e)}`);
      return null;
    }
  };

  const add = (input: AnnotationIn) =>
    saving(async () => {
      const made = await api.annotate(paperId, input);
      setList((all) => [...all, made]);
      return made;
    });

  const edit = (id: string, patch: AnnotationPatch) =>
    saving(async () => {
      const changed = await api.editAnnotation(paperId, id, patch);
      setList((all) => all.map((a) => (a.id === id ? changed : a)));
    });

  const remove = (id: string) =>
    saving(async () => {
      await api.removeAnnotation(paperId, id);
      setList((all) => all.filter((a) => a.id !== id));
    });

  return { list, add, edit, remove };
}

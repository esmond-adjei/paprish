import type { DocModel, Sentence } from "@/types/docmodel";

const UNREAD = /^(references|bibliography|acknowledge?ments?)$/i;

/** The sentences worth hearing, in reading order: everything but references and thanks. */
export const readable = (doc: DocModel): Sentence[] =>
  doc.sentences.filter((s) => !UNREAD.test((s.section ?? "").replace(/^[\d.\s]+/, "").trim()));

/** The first sentence that ends below a place, so reading starts with what is on screen. */
export function startAt(sentences: Sentence[], at: { page: number; y: number }): number {
  const found = sentences.findIndex((s) => {
    const end = s.bboxes?.at(-1);
    if (!end) return s.page >= at.page;
    return end.page > at.page || (end.page === at.page && end.y1 > at.y);
  });
  return Math.max(0, found);
}

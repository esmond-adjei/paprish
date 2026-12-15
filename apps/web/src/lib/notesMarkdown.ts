import { API } from "@/lib/api";
import type { Annotation } from "@/types/library";

export const inPageOrder = (list: Annotation[]) =>
  [...list].sort((a, b) => a.page - b.page || (a.bboxes?.[0]?.y0 ?? 0) - (b.bboxes?.[0]?.y0 ?? 0));

/** A paper's highlights in page order, then its notebook, as Markdown that Obsidian reads. */
export function paperMarkdown(
  title: string,
  link: string,
  annotations: Annotation[],
  notebook: string,
): string {
  const parts = [`# ${title}`, `[Open in Paprish](${link})`];
  const marks = inPageOrder(annotations).map((a) => {
    const quote = a.quote ? `> ${a.quote} (page ${a.page})` : `Page ${a.page}`;
    return a.comment ? `${quote}\n\n${a.comment}` : quote;
  });
  if (marks.length) parts.push("## Highlights", marks.join("\n\n---\n\n"));
  // Pictures are kept as API paths; a Markdown file read elsewhere needs the whole address.
  if (notebook.trim())
    parts.push("## Notes", notebook.trim().replaceAll("](/papers/", `](${API}/papers/`));
  return `${parts.join("\n\n")}\n`;
}

import { api } from "@/lib/api";
import { download, safeName } from "@/lib/download";
import type { Annotation, PaperRecord } from "@/types/library";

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
  if (notebook.trim()) parts.push("## Notes", notebook.trim());
  return `${parts.join("\n\n")}\n`;
}

export async function saveAnnotatedPdf(paper: PaperRecord, annotations: Annotation[]) {
  const [{ annotatedPdf }, original] = await Promise.all([
    import("./annotatedPdf"),
    fetch(api.pdfUrl(paper.id)).then((r) => {
      if (!r.ok) throw new Error("The PDF could not be read.");
      return r.arrayBuffer();
    }),
  ]);
  const bytes = await annotatedPdf(original, annotations);
  download(
    new Blob([bytes as BlobPart], { type: "application/pdf" }),
    `${safeName(paper.title, 80)} - highlighted.pdf`,
  );
}

export async function exportPaperNotes(paper: PaperRecord, annotations: Annotation[]) {
  const notebook = await api.notebook(paper.id);
  const text = paperMarkdown(
    paper.title,
    `${window.location.origin}/p/${paper.id}`,
    annotations,
    notebook?.text ?? "",
  );
  download(new Blob([text], { type: "text/markdown" }), `${safeName(paper.title, 80)}.md`);
}

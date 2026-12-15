import { api } from "@/lib/api";
import { download, safeName } from "@/lib/download";
import { paperMarkdown } from "@/lib/notesMarkdown";
import type { Annotation, PaperRecord } from "@/types/library";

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

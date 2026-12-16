import { api } from "@/lib/api";
import { download, safeName } from "@/lib/download";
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

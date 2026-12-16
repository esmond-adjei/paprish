import type { Annotation, PaperRecord } from "@/types/library";
import { api } from "./api";
import { download, safeName } from "./download";
import { paperMarkdown } from "./notesMarkdown";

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

import { download, safeName } from "@/lib/download";
import { inPageOrder, paperMarkdown } from "@/lib/notesMarkdown";
import type { Annotation, Note, PaperRecord } from "@/types/library";

interface Gathered {
  paper: PaperRecord;
  notebook: Note | null;
  highlights: Annotation[];
}

/** Papers with a notebook or a highlight, each with them. */
export function gather(papers: PaperRecord[], notes: Note[], marks: Annotation[]): Gathered[] {
  const notebooks = new Map(notes.flatMap((n) => (n.paper_id ? [[n.paper_id, n] as const] : [])));
  return papers
    .map((paper) => ({
      paper,
      notebook: notebooks.get(paper.id) ?? null,
      highlights: inPageOrder(marks.filter((m) => m.paper_id === paper.id)),
    }))
    .filter((g) => g.notebook?.text.trim() || g.highlights.length);
}

const link = (id: string) => `${window.location.origin}/p/${id}`;
const today = () => new Date().toISOString().slice(0, 10);

/** One Markdown file per paper, named by title and kept unique, for an Obsidian vault. */
export function markdownFiles(gathered: Gathered[], linkTo: (id: string) => string) {
  const files: Record<string, string> = {};
  for (const g of gathered) {
    const base = safeName(g.paper.title, 80);
    let name = `${base}.md`;
    for (let n = 2; name in files; n++) name = `${base} (${n}).md`;
    files[name] = paperMarkdown(
      g.paper.title,
      linkTo(g.paper.id),
      g.highlights,
      g.notebook?.text ?? "",
    );
  }
  return files;
}

export async function saveLibraryMarkdown(gathered: Gathered[]) {
  const { strToU8, zipSync } = await import("fflate");
  const folder = `Paprish notes ${today()}`;
  const files = markdownFiles(gathered, link);
  const zip = zipSync(
    Object.fromEntries(
      Object.entries(files).map(([name, text]) => [`${folder}/${name}`, strToU8(text)]),
    ),
  );
  download(new Blob([zip as BlobPart], { type: "application/zip" }), `${folder}.zip`);
}

export function saveLibraryJson(gathered: Gathered[]) {
  const everything = {
    exported_at: new Date().toISOString(),
    papers: gathered.map(({ paper, notebook, highlights }) => ({
      id: paper.id,
      title: paper.title,
      authors: paper.authors ?? [],
      year: paper.year ?? null,
      doi: paper.doi ?? null,
      arxiv_id: paper.arxiv_id ?? null,
      link: link(paper.id),
      notebook: notebook && {
        markdown: notebook.text,
        doc: notebook.doc,
        updated_at: notebook.updated_at,
      },
      highlights: highlights.map((h) => ({
        id: h.id,
        page: h.page,
        quote: h.quote,
        comment: h.comment,
        color: h.color ?? "yellow",
        boxes: h.bboxes ?? [],
        created_at: h.created_at,
        updated_at: h.updated_at,
      })),
    })),
  };
  download(
    new Blob([JSON.stringify(everything, null, 2)], { type: "application/json" }),
    `Paprish notes ${today()}.json`,
  );
}

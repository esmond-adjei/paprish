import type { PaperRecord } from "@/types/library";

export const SEP = " / ";
export const ALL = "";
export const UNFILED = "\u0000unfiled";
/** Not a folder: the view of every notebook and highlight. */
export const NOTES = "\u0000notes";
export const PAPER_DRAG = "application/x-paprish-paper";

export const within = (path: string, folder: string) =>
  path === folder || path.startsWith(folder + SEP);

/** Papers shown for a folder choice: all, those in no folder, or those in the folder and its subfolders. */
export function inFolder(papers: PaperRecord[], folder: string): PaperRecord[] {
  if (folder === ALL) return papers;
  if (folder === UNFILED) return papers.filter((p) => !p.collections?.length);
  return papers.filter((p) => (p.collections ?? []).some((c) => within(c, folder)));
}

/** The paper's folders after a move: it leaves the folder it was dragged from, or all of them. */
export function movedTo(paper: PaperRecord, target: string | null, from: string): string[] {
  const kept =
    from === ALL || from === UNFILED
      ? []
      : (paper.collections ?? []).filter((c) => !within(c, from));
  return target ? [...new Set([...kept, target])] : kept;
}

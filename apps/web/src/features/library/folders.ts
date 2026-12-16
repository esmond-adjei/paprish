import type { PaperRecord } from "@/types/library";

export const SEP = " / ";
export const ALL = "";
export const UNFILED = "\u0000unfiled";
/** Not a folder: the view of every notebook and highlight. */
export const NOTES = "\u0000notes";
/** The day's questions, which the app puts together. */
export const DAILY = "\u0000daily";
export const DUPLICATES = "\u0000duplicates";
export const TRASH = "\u0000trash";
const VIEWS: string[] = [DAILY, NOTES, DUPLICATES, TRASH];
/** Whether a choice in the sidebar is its own view rather than a list of papers. */
export const isView = (choice: string) => VIEWS.includes(choice);
export const PAPER_DRAG = "application/x-paprish-paper";
export const FOLDER_DRAG = "application/x-paprish-folder";

export const nameOf = (path: string) => path.split(SEP).at(-1) ?? path;
export const parentOf = (path: string) => path.split(SEP).slice(0, -1).join(SEP);
export const pathIn = (parent: string, name: string) => (parent ? `${parent}${SEP}${name}` : name);

/** Whether a folder can go into another, or to the top level for "". */
export const canMove = (path: string, parent: string) =>
  parentOf(path) !== parent && !within(parent, path);

/** A path after the folder holding it has moved. */
export const followed = (path: string, from: string, to: string) =>
  within(path, from) ? to + path.slice(from.length) : path;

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

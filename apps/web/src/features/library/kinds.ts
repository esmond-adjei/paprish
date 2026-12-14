import {
  Book,
  BookOpen,
  File,
  FileChartColumn,
  FilePen,
  FileText,
  Globe,
  GraduationCap,
  type LucideIcon,
  Presentation,
  ScrollText,
} from "lucide-react";
import type { PaperRecord } from "@/types/library";

type Kind = NonNullable<PaperRecord["kind"]>;

// Borrowed from the map's branch colours, which are already tuned for both themes.
const tint = (branch: string) =>
  `color-mix(in srgb, var(--b-${branch}-line) var(--kind-mix), var(--b-${branch}-fill))`;

/** What sort of work a paper is, drawn the way Zotero sorts its items. */
export const KINDS: Record<Kind, { icon: LucideIcon; label: string; color: string }> = {
  "journal-article": { icon: FileText, label: "Journal article", color: tint("claim") },
  "conference-paper": { icon: Presentation, label: "Conference paper", color: tint("question") },
  preprint: { icon: FilePen, label: "Preprint", color: tint("method") },
  thesis: { icon: GraduationCap, label: "Thesis", color: tint("definition") },
  book: { icon: Book, label: "Book", color: tint("result") },
  "book-section": { icon: BookOpen, label: "Book chapter", color: tint("result") },
  report: { icon: FileChartColumn, label: "Report", color: "var(--accent)" },
  manuscript: { icon: ScrollText, label: "Manuscript", color: tint("limitation") },
  "web-page": { icon: Globe, label: "Web page", color: tint("claim") },
  document: { icon: File, label: "Document", color: tint("other") },
};

export const kindOf = (paper: Pick<PaperRecord, "kind">) => KINDS[paper.kind ?? "document"];

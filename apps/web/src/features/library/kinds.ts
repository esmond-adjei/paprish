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

/** What sort of work a paper is, drawn the way Zotero sorts its items. */
export const KINDS: Record<Kind, { icon: LucideIcon; label: string }> = {
  "journal-article": { icon: FileText, label: "Journal article" },
  "conference-paper": { icon: Presentation, label: "Conference paper" },
  preprint: { icon: FilePen, label: "Preprint" },
  thesis: { icon: GraduationCap, label: "Thesis" },
  book: { icon: Book, label: "Book" },
  "book-section": { icon: BookOpen, label: "Book chapter" },
  report: { icon: FileChartColumn, label: "Report" },
  manuscript: { icon: ScrollText, label: "Manuscript" },
  "web-page": { icon: Globe, label: "Web page" },
  document: { icon: File, label: "Document" },
};

export const kindOf = (paper: Pick<PaperRecord, "kind">) => KINDS[paper.kind ?? "document"];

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
import { branchTint } from "@/lib/palette";
import type { PaperRecord } from "@/types/library";

type Kind = NonNullable<PaperRecord["kind"]>;

/** What sort of work a paper is, drawn the way Zotero sorts its items. */
export const KINDS: Record<Kind, { icon: LucideIcon; label: string; color: string }> = {
  "journal-article": { icon: FileText, label: "Journal article", color: branchTint("claim") },
  "conference-paper": {
    icon: Presentation,
    label: "Conference paper",
    color: branchTint("question"),
  },
  preprint: { icon: FilePen, label: "Preprint", color: branchTint("method") },
  thesis: { icon: GraduationCap, label: "Thesis", color: branchTint("definition") },
  book: { icon: Book, label: "Book", color: branchTint("result") },
  "book-section": { icon: BookOpen, label: "Book chapter", color: branchTint("result") },
  report: { icon: FileChartColumn, label: "Report", color: "var(--accent)" },
  manuscript: { icon: ScrollText, label: "Manuscript", color: branchTint("limitation") },
  "web-page": { icon: Globe, label: "Web page", color: branchTint("claim") },
  document: { icon: File, label: "Document", color: branchTint("other") },
};

export const kindOf = (paper: Pick<PaperRecord, "kind">) => KINDS[paper.kind ?? "document"];

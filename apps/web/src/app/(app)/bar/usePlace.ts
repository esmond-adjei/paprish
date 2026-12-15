import { useMemo } from "react";
import { chapterAt, chaptersOf, lastPage, type Pages } from "@/lib/reading";
import { useReadTo } from "@/lib/readTo";
import { useReading } from "@/stores/reading";
import type { PaperRecord } from "@/types/library";

const NONE: Pages = {};

/** Where the reader is in a paper, and what its pages and sections are. */
export function usePlace(paper: PaperRecord) {
  const { id } = paper;
  const at = useReading((s) => s.place[id]);
  const doc = useReading((s) => s.about[id]?.doc ?? null);
  const pages = useReading((s) => s.byPaper[id]?.pages ?? NONE);
  const saved = useReadTo(id, paper.page_count);
  const of = at?.of ?? paper.page_count ?? saved?.of ?? 0;
  const page = at?.page ?? saved?.page ?? 1;
  const chapters = useMemo(() => chaptersOf(doc, of), [doc, of]);
  return {
    page,
    of,
    pages,
    chapters,
    chapter: chapterAt(chapters, page),
    furthest: Math.max(page, saved?.page ?? 0),
    end: lastPage(doc, of),
  };
}

export type Place = ReturnType<typeof usePlace>;

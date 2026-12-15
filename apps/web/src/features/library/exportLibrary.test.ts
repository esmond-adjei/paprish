import { expect, test } from "vitest";
import type { Annotation, Note, PaperRecord } from "@/types/library";
import { gather, markdownFiles } from "./exportLibrary";

const paper = (id: string, title: string) => ({ id, title }) as PaperRecord;
const mark = (paper_id: string, page: number) =>
  ({
    id: `${paper_id}${page}`,
    paper_id,
    page,
    quote: `On ${page}`,
    bboxes: [],
  }) as unknown as Annotation;
const note = (paper_id: string, text: string) => ({ paper_id, text }) as Note;

test("only papers with notes are gathered, their highlights in page order", () => {
  const got = gather(
    [paper("a", "A"), paper("b", "B"), paper("c", "C")],
    [note("b", "Thoughts"), note("c", "  ")],
    [mark("a", 3), mark("a", 1)],
  );
  expect(got.map((g) => g.paper.id)).toEqual(["a", "b"]);
  expect(got[0]?.highlights.map((h) => h.page)).toEqual([1, 3]);
});

test("papers with the same title get files of their own", () => {
  const files = markdownFiles(
    gather(
      [paper("a", "Same: title"), paper("b", "Same: title")],
      [note("a", "x"), note("b", "y")],
      [],
    ),
    (id) => `http://here/p/${id}`,
  );
  expect(Object.keys(files)).toEqual(["Same - title.md", "Same - title (2).md"]);
  expect(files["Same - title (2).md"]).toContain("(http://here/p/b)");
});

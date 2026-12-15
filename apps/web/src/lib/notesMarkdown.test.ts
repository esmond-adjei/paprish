import { expect, test } from "vitest";
import type { Annotation } from "@/types/library";
import { paperMarkdown } from "./notesMarkdown";

const note = (over: Partial<Annotation>): Annotation => ({
  id: "n1",
  paper_id: "p",
  page: 1,
  bboxes: [],
  quote: "A quote",
  color: "green",
  comment: "",
  created_at: "",
  updated_at: "",
  ...over,
});

test("highlights come in page order, then the notebook", () => {
  const list = [note({ id: "b", page: 4, quote: "Later" }), note({ id: "a", comment: "Why?" })];
  expect(paperMarkdown("Paper", "http://x/p/p", list, "My *thoughts*\n")).toBe(
    "# Paper\n\n[Open in Paprish](http://x/p/p)\n\n## Highlights\n\n" +
      "> A quote (page 1)\n\nWhy?\n\n---\n\n> Later (page 4)\n\n## Notes\n\nMy *thoughts*\n",
  );
});

test("empty parts are left out", () => {
  expect(paperMarkdown("Paper", "l", [], "  ")).toBe("# Paper\n\n[Open in Paprish](l)\n");
  expect(paperMarkdown("Paper", "l", [], "Only notes")).toBe(
    "# Paper\n\n[Open in Paprish](l)\n\n## Notes\n\nOnly notes\n",
  );
});

test("pictures in the notebook get the API's whole address, so the file reads elsewhere", () => {
  const md = paperMarkdown(
    "T",
    "http://x/p/1",
    [],
    "![Cut from page 2](/papers/1/notebook/pictures/ab.png)",
  );
  expect(md).toContain(
    "![Cut from page 2](http://localhost:8000/papers/1/notebook/pictures/ab.png)",
  );
});

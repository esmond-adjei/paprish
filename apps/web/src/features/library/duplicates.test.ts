import { expect, test } from "vitest";
import type { DuplicateCopy, PaperRecord } from "@/types/library";
import { factsOf, gains, losesMap } from "./duplicates";

const copy = (id: string, over: Partial<DuplicateCopy> = {}, paper: Partial<PaperRecord> = {}) =>
  ({
    paper: { id, title: "Fast sorts", source: "upload", status: "ready", ...paper },
    ...over,
  }) as DuplicateCopy;

test("says what merging adds to the kept copy", () => {
  const a = copy("a", { highlights: 1 });
  const b = copy("b", { highlights: 3, chats: 1, has_notes: true });
  expect(gains([a, b], "a")).toBe("Adds 3 highlights, 1 chat and notes");
  expect(gains([a, b], "b")).toBe("Adds 1 highlight");
  expect(gains([a, copy("c")], "a")).toBe(null);
});

test("says what the copies share once, and what sets each apart", () => {
  expect(
    factsOf([
      copy("a", {}, { year: 2020, page_count: 12 }),
      copy("b", {}, { year: 2021, page_count: 12, title: "Fast sorts!" }),
    ]),
  ).toEqual({
    shared: ["12 pages", "Your PDF"],
    own: [
      ["Fast sorts", "2020"],
      ["Fast sorts!", "2021"],
    ],
  });
});

test("warns only when the kept copy would leave a map behind", () => {
  const copies = [copy("a", {}, { graph_version: 1 }), copy("b")];
  expect(losesMap(copies, "a")).toBe(false);
  expect(losesMap(copies, "b")).toBe(true);
});

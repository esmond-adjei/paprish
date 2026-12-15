import { expect, test } from "vitest";
import type { DuplicateCopy, PaperRecord } from "@/types/library";
import { factsOf, losesMap, madeIn, outcome, reasonOf } from "./duplicates";

const copy = (id: string, over: Partial<DuplicateCopy> = {}, paper: Partial<PaperRecord> = {}) =>
  ({
    paper: { id, title: "Fast sorts", source: "upload", status: "ready", ...paper },
    ...over,
  }) as DuplicateCopy;

test("says what the copies share", () => {
  const copies = [copy("a"), copy("b")] as [DuplicateCopy, DuplicateCopy];
  expect(reasonOf({ copies, reasons: ["title"] })).toBe("Same title");
  expect(reasonOf({ copies, reasons: ["arxiv", "title"] })).toBe("Same arXiv id and title");
});

test("says what was made in a copy and what merging moves", () => {
  const a = copy("a", { highlights: 1, read_seconds: 30 });
  const b = copy("b", { highlights: 3, chats: 1, has_notes: true, read_seconds: 720 });
  expect(madeIn(a)).toEqual(["1 highlight"]);
  expect(madeIn(b)).toEqual(["3 highlights", "1 chat", "notes", "read for 12 min"]);
  expect(outcome([a, b], "a")).toBe(
    "3 highlights, 1 chat and notes will join this copy, and the other copy goes to Trash.",
  );
  expect(outcome([a, b, copy("c")], "b")).toBe(
    "1 highlight will join this copy, and the other 2 go to Trash.",
  );
  expect(outcome([a, copy("c")], "a")).toBe("The other copy goes to Trash.");
});

test("marks the facts the copies disagree on", () => {
  const [a, b] = factsOf([
    copy("a", {}, { year: 2020, page_count: 12 }),
    copy("b", {}, { year: 2021, page_count: 12 }),
  ]);
  expect(a).toEqual([
    { text: "Your PDF", differs: false },
    { text: "2020", differs: true },
    { text: "12 pages", differs: false },
  ]);
  expect(b?.[1]).toEqual({ text: "2021", differs: true });
});

test("warns only when the kept copy would leave a map behind", () => {
  const copies = [copy("a", {}, { graph_version: 1 }), copy("b")];
  expect(losesMap(copies, "a")).toBe(false);
  expect(losesMap(copies, "b")).toBe(true);
});

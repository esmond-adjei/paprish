import { expect, test } from "vitest";
import { mergeLines, toBoxes } from "@/features/reader/geometry";
import { groupsOf, mapMarks, notesAsMarkdown, ownMarks } from "@/features/reader/highlights";
import { indexGraph } from "@/lib/graph";
import { sample } from "@/testing/fixtures";
import type { Annotation, BBox } from "@/types/library";

const box = (x0: number, y0: number, x1: number, y1: number, page = 1): BBox => ({
  page,
  x0,
  y0,
  x1,
  y1,
});

const note = (over: Partial<Annotation>): Annotation => ({
  id: "n1",
  paper_id: "p",
  page: 1,
  bboxes: [box(0, 10, 50, 20)],
  quote: "A quote",
  color: "green",
  comment: "",
  created_at: "",
  updated_at: "",
  ...over,
});

test("text runs on one line become one box, other lines and columns stay apart", () => {
  const merged = mergeLines([
    box(52, 10, 90, 20),
    box(10, 11, 50, 21),
    box(10, 24, 60, 34),
    box(300, 10, 350, 20),
    box(10, 10, 50, 20, 2),
  ]);
  expect(merged).toEqual([
    box(10, 10, 90, 21),
    box(300, 10, 350, 20),
    box(10, 24, 60, 34),
    box(10, 10, 50, 20, 2),
  ]);
});

test("screen rectangles become PDF points at any zoom, without slivers", () => {
  const frame = { left: 100, top: 50, right: 712, bottom: 842 };
  const rects = [
    { left: 120, top: 70, right: 160, bottom: 90 },
    { left: 160, top: 70, right: 160.5, bottom: 90 },
  ];
  expect(toBoxes(rects, 3, frame, 2)).toEqual([box(10, 10, 30, 20, 3)]);
});

test("map marks follow the page, skip unplaced quotes and take their branch's group", () => {
  const graph = sample();
  const spans = graph.nodes.flatMap((n) => (n.synthetic ? [] : (n.spans ?? [])));
  spans.forEach((s, i) => {
    s.bboxes = i === 0 ? [] : [box(0, 1000 - i, 10, 1010 - i, s.page)];
  });
  const marks = mapMarks(indexGraph(graph), false);
  expect(marks).toHaveLength(spans.length - 1);
  const order = marks.map((m) => m.page * 10000 + (m.boxes[0]?.y0 ?? 0));
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(groupsOf(marks).reduce((n, g) => n + g.count, 0)).toBe(marks.length);
  expect(groupsOf(marks).map((g) => g.label)).toContain("Prior work");
});

test("notes export in page order with their quotes", () => {
  const list = [note({ id: "b", page: 4, quote: "Later" }), note({ id: "a", comment: "Why?" })];
  expect(ownMarks(list).map((m) => m.id)).toEqual(["a", "b"]);
  expect(notesAsMarkdown("Paper", list)).toBe(
    "# Paper\n\n> A quote (page 1)\n\nWhy?\n\n---\n\n> Later (page 4)\n",
  );
});

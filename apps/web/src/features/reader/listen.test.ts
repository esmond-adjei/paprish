import { describe, expect, it } from "vitest";
import type { DocModel, Sentence } from "@/types/docmodel";
import { readable, startAt } from "./listen";

const box = (page: number, y0: number, y1: number) => ({ page, x0: 0, x1: 100, y0, y1 });
const sentence = (id: string, section: string, ...bboxes: ReturnType<typeof box>[]): Sentence => ({
  id,
  text: id,
  page: bboxes[0]?.page ?? 1,
  section,
  bboxes,
});

const doc = {
  sentences: [
    sentence("a", "1 Introduction", box(1, 10, 20)),
    sentence("b", "1 Introduction", box(1, 30, 40), box(1, 40, 50)),
    sentence("c", "2 Method", box(1, 90, 95), box(2, 5, 15)),
    sentence("d", "Acknowledgments", box(2, 60, 70)),
    sentence("e", "References", box(2, 80, 90)),
  ],
} as unknown as DocModel;

describe("reading a paper aloud", () => {
  it("leaves out the references and thanks", () => {
    expect(readable(doc).map((s) => s.id)).toEqual(["a", "b", "c"]);
  });

  it("starts with the first sentence that ends below the place", () => {
    const list = readable(doc);
    expect(startAt(list, { page: 1, y: 0 })).toBe(0);
    expect(startAt(list, { page: 1, y: 45 })).toBe(1);
    expect(startAt(list, { page: 1, y: 60 })).toBe(2);
    expect(startAt(list, { page: 2, y: 10 })).toBe(2);
    expect(startAt(list, { page: 3, y: 0 })).toBe(0);
  });
});

import { describe, expect, it } from "vitest";
import type { DocModel } from "@/types/docmodel";
import { chapterAt, chaptersOf, clock, lastPage, localDay, minutes, paceOf } from "./reading";

const section = (title: string, page: number, y: number, level = 1) => ({
  id: title,
  title,
  page,
  y,
  level,
});
const doc = {
  pages: [1, 2, 3, 4, 5, 6].map((n) => ({ n, width: 612, height: 800 })),
  sections: [
    section("Introduction", 1, 300),
    section("Background", 1, 600, 2),
    section("Method", 3, 60),
    section("Results", 4, 500),
  ],
  bibliography: [{ id: "b", bboxes: [{ page: 5, x0: 0, y0: 0, x1: 1, y1: 1 }] }],
} as unknown as DocModel;

describe("reading", () => {
  it("splits a paper into its top-level sections, ending at the references", () => {
    const chapters = chaptersOf(doc, 6);
    expect(chapters).toEqual([
      { title: "Introduction", from: 1, to: 2 },
      { title: "Method", from: 3, to: 4 },
      { title: "Results", from: 4, to: 5 },
    ]);
    expect(chapterAt(chapters, 4)?.title).toBe("Results");
    expect(chapterAt(chapters, 6)).toBeUndefined();
    expect(chaptersOf(null, 6)).toEqual([]);
    expect(lastPage(null, 6)).toBe(6);
  });

  it("learns a pace only from pages really read", () => {
    expect(paceOf({ 1: 100, 2: 140 })).toBeNull();
    expect(paceOf({ 1: 100, 2: 140, 3: 5 })).toBeNull();
    expect(paceOf({ 1: 100, 2: 140, 3: 5, 4: 120 })).toBe(120);
  });

  it("says times plainly", () => {
    expect([20, 90, 3600, 5400].map(minutes)).toEqual(["<1 min", "1 min", "1 h", "1 h 30 min"]);
    expect(clock(65_000)).toBe("1:05");
    expect(clock(-5)).toBe("0:00");
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});

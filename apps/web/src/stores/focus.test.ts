import { describe, expect, it } from "vitest";
import { elapsed, goalName, progress, type Session } from "./focus";

const session = (over: Partial<Session>): Session => ({
  paperId: "p",
  goal: { kind: "minutes", count: 25 },
  startedAt: 0,
  kept: 0,
  since: null,
  pages: {},
  cards: 0,
  ...over,
});

describe("a focus session", () => {
  it("counts only the time it was running", () => {
    expect(elapsed(session({ kept: 60_000 }), 999_999)).toBe(60_000);
    expect(elapsed(session({ kept: 60_000, since: 1000 }), 31_000)).toBe(90_000);
  });

  it("measures each kind of goal, never past done", () => {
    const pages = { 2: 5, 3: 30, 4: 25, 9: 60 };
    const chapter = { title: "Method", from: 3, to: 6 };
    expect(progress(session({ goal: { kind: "section", chapter }, pages }))).toBe(0.5);
    expect(progress(session({ goal: { kind: "pages", count: 2 }, pages }))).toBe(1);
    expect(progress(session({ kept: 5 * 60_000 }))).toBe(0.2);
    expect(progress(session({ goal: { kind: "cards", count: 10 }, cards: 4 }))).toBe(0.4);
  });

  it("names its goal", () => {
    expect(goalName({ kind: "section", chapter: { title: "Method", from: 1, to: 2 } })).toBe(
      "Finish Method",
    );
    expect(goalName({ kind: "pages", count: 1 })).toBe("1 page");
    expect(goalName({ kind: "minutes", count: 25 })).toBe("25 minutes");
  });
});

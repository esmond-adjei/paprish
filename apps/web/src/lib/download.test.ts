import { describe, expect, it } from "vitest";
import { safeName } from "./download";

describe("safeName", () => {
  it("keeps a colon's pause and drops refused characters", () => {
    expect(safeName("Ekya: Continuous Learning / [v2]?")).toBe("Ekya - Continuous Learning v2");
  });

  it("cuts long names at a word", () => {
    expect(safeName("one two three four five", 12)).toBe("one two");
    expect(safeName("   ")).toBe("Untitled");
  });
});

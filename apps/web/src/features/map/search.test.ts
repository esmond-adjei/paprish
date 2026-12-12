import { describe, expect, it } from "vitest";
import { searchNodes } from "@/features/map/search";
import { indexGraph } from "@/lib/graph";
import { sample } from "@/testing/fixtures";

describe("search", () => {
  const index = indexGraph(sample());

  it("ranks label matches first", () => {
    const hits = searchNodes(index, "bleu german");
    expect(hits[0]?.id).toBe("r2");
    expect(hits[0]?.field).toBe("label");
  });

  it("needs every word to match", () => {
    expect(searchNodes(index, "bleu zzzz")).toEqual([]);
  });

  it("finds words that only appear in the source quote", () => {
    const hits = searchNodes(index, "ensembles");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.some((h) => h.field !== "label")).toBe(true);
  });

  it("ignores case and accents, and returns nothing for an empty query", () => {
    expect(searchNodes(index, "BLÉU").length).toBeGreaterThan(0);
    expect(searchNodes(index, "   ")).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import type { GraphIndex } from "@/lib/graph";
import type { Node } from "@/types/papergraph";
import { answer, deckOf, dueCards, nextDue } from "./deck";

const node = (id: string, type: Node["type"], importance: number, extra: Partial<Node> = {}) =>
  ({ id, type, label: `Result: ${id}`, summary: `${id} in short`, importance, ...extra }) as Node;

const index = {
  graph: {
    nodes: [
      node("r1", "result", 0.2),
      node("r2", "result", 0.9),
      node("bad", "result", 1, { verification: { status: "failed" } } as Partial<Node>),
      node("bare", "result", 1, { summary: null }),
      node("group", "method", 1, { synthetic: true }),
    ],
  },
} as unknown as GraphIndex;

const terms = [
  {
    term: "Mobile edge computing",
    forms: ["MEC"] as [string],
    meaning: "Computing near the user.",
  },
  { term: "Empty", forms: ["e"] as [string], meaning: " " },
];

describe("a paper's cards", () => {
  it("comes from its terms and its verified topics, most important first", () => {
    const deck = deckOf(terms, index);
    expect(deck.map((c) => c.id)).toEqual(["t:mobile edge computing", "n:r2", "n:r1"]);
    expect(deck[1]).toMatchObject({ front: "r2", back: "r2 in short", kind: "result" });
    expect(deckOf(terms, null)).toHaveLength(1);
  });

  it("brings missed cards back today and known ones later", () => {
    const deck = deckOf(terms, index);
    let progress = answer({}, "n:r2", true, 100);
    progress = answer(progress, "n:r1", false, 100);
    expect(progress["n:r2"]).toEqual({ box: 1, due: 101 });
    expect(progress["n:r1"]).toEqual({ box: 0, due: 100 });
    expect(dueCards(deck, progress, 100).map((c) => c.id)).toEqual([
      "t:mobile edge computing",
      "n:r1",
    ]);
    expect(nextDue(deck, progress, 100)).toBe(1);
    progress = answer(progress, "n:r2", true, 101);
    expect(progress["n:r2"]).toEqual({ box: 2, due: 104 });
    expect(answer(progress, "n:r2", false, 104)["n:r2"]).toEqual({ box: 0, due: 104 });
  });
});

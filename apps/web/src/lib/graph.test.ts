import { expect, it } from "vitest";
import type { Node, PaperGraph } from "@/types/papergraph";
import { hueOf, indexGraph } from "./graph";

const topic = (id: string, type: Node["type"]): Node => ({ id, type, label: id, importance: 0.5 });

it("gives branches of one type different colours", () => {
  const branches = [
    topic("m1", "method"),
    topic("m2", "method"),
    topic("r1", "result"),
    topic("p0", "prior_work"),
  ];
  const nodes = [topic("g0", "gist"), ...branches, topic("m3", "method")];
  const edges = [...branches.map((b) => ["g0", b.id]), ["m2", "m3"]].map(([source, target], i) => ({
    id: `e${i}`,
    source,
    target,
    type: "contains",
  }));
  const index = indexGraph({ root_id: "g0", nodes, edges } as unknown as PaperGraph);
  const hues = branches.map((b) => hueOf(index, b.id));
  expect(hues[0]).toBe("method");
  expect(hues[2]).toBe("result");
  expect(hues[3]).toBe("other");
  expect(new Set(hues).size).toBe(4);
  expect(hueOf(index, "m3")).toBe("method");
});

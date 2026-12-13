import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { indexGraph } from "@/lib/graph";
import type { PaperGraph } from "@/types/papergraph";
import { briefOf } from "./brief";

const graph: PaperGraph = JSON.parse(
  readFileSync(
    new URL("../../../../../fixtures/sample-papergraph.v2.json", import.meta.url),
    "utf8",
  ),
);

describe("the spoken brief", () => {
  const parts = briefOf(indexGraph(graph));
  const text = parts.map((p) => p.text).join(" ");

  it("goes from the paper's gist and question to its method, results, claims and limits", () => {
    expect(parts[0]?.text).toMatch(/^Attention Is All You Need by .+, 2017\.$/);
    const order = [
      "In short.",
      "The question it asks.",
      "How it works.",
      "What it found.",
      "What it argues.",
      "Where it falls short.",
    ];
    const at = order.map((lead) => text.indexOf(lead));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("speaks only real topics of the map, each once, without group labels", () => {
    const ids = parts.slice(1).map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(graph.nodes.find((n) => n.id === id)?.synthetic).not.toBe(true);
    expect(text).not.toMatch(/Grouping node|Method: |Results: /);
  });

  it("leaves out what failed verification", () => {
    const failed = structuredClone(graph);
    const best = failed.nodes
      .filter((n) => n.type === "result")
      .sort((a, b) => b.importance - a.importance)[0];
    if (best) best.verification = { status: "failed" };
    const ids = briefOf(indexGraph(failed)).map((p) => p.id);
    expect(ids).not.toContain(best?.id);
  });

  it("lasts a few minutes when read", () => {
    const words = text.split(/\s+/).length;
    expect(words).toBeGreaterThan(120);
    expect(words).toBeLessThan(800);
  });
});

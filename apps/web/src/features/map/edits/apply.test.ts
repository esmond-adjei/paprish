import { describe, expect, it } from "vitest";
import type { MapEdit } from "@/types/library";
import type { PaperGraph } from "@/types/papergraph";
import { applyEdits } from "./apply";

const span = (ids: string[]) => ({ quote: "q", page: 1, sentence_ids: ids, bboxes: [] });
const graph = {
  paper: { id: "p", title: "P" },
  root_id: "r",
  nodes: [
    { id: "r", type: "thesis", label: "Root", importance: 1 },
    { id: "m", type: "method", label: "Fast sort", importance: 0.8, spans: [span(["s1", "s2"])] },
    { id: "c", type: "claim", label: "Inside", importance: 0.5 },
    { id: "x", type: "claim", label: "Other", importance: 0.4 },
  ],
  edges: [
    { id: "e1", source: "r", target: "m", type: "contains" },
    { id: "e2", source: "m", target: "c", type: "contains" },
    { id: "e3", source: "x", target: "c", type: "supports" },
    { id: "e4", source: "r", target: "x", type: "contains" },
  ],
  provenance: {},
} as unknown as PaperGraph;

const edit = (e: Partial<MapEdit>): MapEdit => ({
  paper_id: "p",
  node_id: "m",
  anchor_type: "method",
  anchor_label: "Fast sort",
  anchor_sentences: ["s1", "s2"],
  updated_at: "",
  ...e,
});

describe("applyEdits", () => {
  it("renames and re-ranks without touching the built map", () => {
    const out = applyEdits(graph, [edit({ label: "Quick sort", importance: 0.1 })]);
    expect(out.graph.nodes.find((n) => n.id === "m")).toMatchObject({
      label: "Quick sort",
      importance: 0.1,
    });
    expect(graph.nodes[1]?.label).toBe("Fast sort");
  });

  it("hides a topic with everything inside it and the links that touch them", () => {
    const out = applyEdits(graph, [edit({ hidden: true })]);
    expect(out.graph.nodes.map((n) => n.id)).toEqual(["r", "x"]);
    expect(out.graph.edges.map((e) => e.id)).toEqual(["e4"]);
    expect(out.hidden.map((h) => h.node.label)).toEqual(["Fast sort"]);
  });

  it("finds its topic again after a rebuild by name, then by shared sentences", () => {
    const rebuilt = (label: string, ids: string[]) =>
      ({
        ...graph,
        nodes: graph.nodes.map((n) =>
          n.id === "m" ? { ...n, id: "m2", label, spans: [span(ids)] } : n,
        ),
      }) as PaperGraph;
    expect(applyEdits(rebuilt("Fast sort", []), [edit({ label: "Mine" })]).byNode.has("m2")).toBe(
      true,
    );
    expect(
      applyEdits(rebuilt("Sorting fast", ["s2", "s3"]), [edit({ label: "Mine" })]).byNode.has("m2"),
    ).toBe(true);
    expect(applyEdits(rebuilt("Sorting fast", ["s9"]), [edit({ label: "Mine" })]).byNode.size).toBe(
      0,
    );
  });
});

describe("added topics", () => {
  const answer = (sentences: string[]): MapEdit =>
    edit({
      node_id: "yours-1",
      anchor_type: "",
      anchor_label: "",
      anchor_sentences: sentences,
      added: { label: "Why so fast?", summary: "It sorts in parallel.", spans: [span(sentences)] },
    });

  it("hang under the topic they share sentences with", () => {
    const out = applyEdits(graph, [answer(["s2"])]);
    const hung = out.graph.edges.find((e) => e.target === "yours-1");
    expect(hung).toMatchObject({ source: "m", type: "contains" });
    expect(out.graph.nodes.find((n) => n.id === "yours-1")).toMatchObject({
      label: "Why so fast?",
      tags: ["yours"],
    });
  });

  it("hang under the main claim when they cite nothing on the map, and take renames", () => {
    const out = applyEdits(graph, [{ ...answer(["s9"]), label: "Speed" }]);
    expect(out.graph.edges.find((e) => e.target === "yours-1")?.source).toBe("r");
    expect(out.graph.nodes.find((n) => n.id === "yours-1")?.label).toBe("Speed");
  });
});

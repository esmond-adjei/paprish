import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";
import { describe, expect, it } from "vitest";
import { syntheticGraph } from "@/features/map/demo/synthetic";
import { indexGraph } from "@/lib/graph";
import { readJson } from "@/testing/fixtures";

describe("synthetic graphs", () => {
  const ajv = new Ajv2020({ allErrors: true });
  addFormats(ajv);
  const validate = ajv.compile(readJson("packages/schema/papergraph.schema.json"));

  it.each([100, 2000, 5000])("%i nodes pass the JSON Schema and form one contains tree", (n) => {
    const g = syntheticGraph(n, 42);
    expect(validate(g), JSON.stringify(validate.errors?.slice(0, 3))).toBe(true);
    expect(g.nodes).toHaveLength(n);
    const idx = indexGraph(g);
    for (const node of g.nodes) {
      if (node.id === g.root_id) expect(idx.parent.has(node.id)).toBe(false);
      else expect(idx.parent.has(node.id)).toBe(true);
      if (!node.synthetic) expect(node.spans?.length).toBeGreaterThan(0);
    }
  });

  it("can leave out prior work so the mind map draws every node", () => {
    const g = syntheticGraph(500, 3, { priorWork: false });
    expect(validate(g)).toBe(true);
    expect(g.nodes.some((n) => n.type === "prior_work")).toBe(false);
    expect(g.nodes).toHaveLength(500);
  });

  it("is deterministic per seed", () => {
    expect(syntheticGraph(300, 9)).toEqual(syntheticGraph(300, 9));
    expect(syntheticGraph(300, 9)).not.toEqual(syntheticGraph(300, 10));
  });
});

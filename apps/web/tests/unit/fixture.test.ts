import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";
import { describe, expect, it } from "vitest";

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const schema = read("../../../../packages/schema/papergraph.schema.json");
const fixture = () => read("../../../../fixtures/sample-papergraph.v2.json");

function validator() {
  const ajv = new Ajv2020({ allErrors: true });
  addFormats(ajv);
  return ajv.compile(schema);
}

describe("JSON Schema contract", () => {
  it("accepts the sample fixture", () => {
    const validate = validator();
    expect(validate(fixture()), JSON.stringify(validate.errors)).toBe(true);
  });

  it("rejects unknown node fields, mirroring extra=forbid", () => {
    const graph = fixture();
    graph.nodes[0].colour = "red";
    expect(validator()(graph)).toBe(false);
  });
});

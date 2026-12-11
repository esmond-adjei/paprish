import { readFile, writeFile } from "node:fs/promises";
import { compile, type JSONSchema } from "json-schema-to-typescript";

const schemaDir = new URL("../../../packages/schema/", import.meta.url);
const outDir = new URL("../src/types/", import.meta.url);

const targets = [
  { schema: "papergraph.schema.json", out: "papergraph.ts", name: "PaperGraph" },
  { schema: "viewstate.schema.json", out: "viewstate.ts", name: "ViewState" },
  { schema: "docmodel.schema.json", out: "docmodel.ts", name: "DocModel" },
  { schema: "library.schema.json", out: "library.ts", name: "LibraryContract" },
];

const banner = `/* Generated from packages/schema by scripts/gen-types.ts. Do not edit; run \`make gen\`. */`;

// Adapts Pydantic's output to what json-schema-to-typescript names cleanly:
// property titles become aliases like `Id1`, a $ref with a default becomes a
// duplicate enum, and 2020-12 prefixItems tuples become unknown[].
function normalize(node: unknown): void {
  if (Array.isArray(node)) {
    for (const item of node) normalize(item);
    return;
  }
  if (node === null || typeof node !== "object") return;
  const obj = node as Record<string, unknown>;
  const props = obj.properties as Record<string, Record<string, unknown>> | undefined;
  if (props) {
    for (const prop of Object.values(props)) {
      delete prop.title;
      if ("$ref" in prop) delete prop.default;
    }
  }
  if (Array.isArray(obj.prefixItems)) {
    obj.items = obj.prefixItems;
    delete obj.prefixItems;
  }
  for (const value of Object.values(obj)) normalize(value);
}

for (const t of targets) {
  const schema = JSON.parse(await readFile(new URL(t.schema, schemaDir), "utf8")) as JSONSchema;
  normalize(schema);
  const ts = await compile(schema, t.name, {
    bannerComment: banner,
    additionalProperties: false,
    unreachableDefinitions: true,
    style: { semi: true, singleQuote: false, printWidth: 100 },
  });
  await writeFile(new URL(t.out, outDir), ts);
}

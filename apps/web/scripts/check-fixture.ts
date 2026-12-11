// JSON imports widen string literals, so the fixture is inlined into a `satisfies` check instead.
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const web = new URL("../", import.meta.url);
const fixture = await readFile(new URL("../../fixtures/sample-papergraph.v2.json", web), "utf8");
const cache = new URL(".cache/", web);
await mkdir(cache, { recursive: true });
await writeFile(
  new URL("fixture-check.ts", cache),
  `import type { PaperGraph } from "../src/types/papergraph.ts";\n` +
    `export const sample = ${fixture.trim()} satisfies PaperGraph;\n`,
);
await writeFile(
  new URL("tsconfig.json", cache),
  JSON.stringify({
    extends: "../tsconfig.json",
    include: ["fixture-check.ts"],
    exclude: [],
    compilerOptions: { incremental: false },
  }),
);
execFileSync("tsc", ["-p", ".cache/tsconfig.json"], { cwd: web, stdio: "inherit" });
console.log("fixture type-checks against PaperGraph");

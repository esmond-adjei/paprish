import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, test } from "vitest";

// Shared code imports only shared code; a feature imports shared code and itself; app/ composes features.
const SRC = new URL(".", import.meta.url).pathname;
const SHARED = ["components", "hooks", "lib", "stores", "testing", "types"];

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
  );

const area = (path: string) => {
  const [top, name] = path.split("/");
  return top === "features" ? `features/${name}` : (top ?? "");
};

const imports = (file: string) =>
  [...readFileSync(file, "utf8").matchAll(/(?:from|import)\s*\(?\s*"@\/([^"]+)"/g)].map(
    (m) => m[1] ?? "",
  );

test.each(files(SRC).map((f) => relative(SRC, f)))("%s imports only what its layer may", (file) => {
  const own = area(file);
  if (own === "app" || (!own.includes("/") && !SHARED.includes(own))) return;
  for (const target of imports(join(SRC, file))) {
    const to = area(target);
    const allowed = SHARED.includes(to) || (own.startsWith("features/") && to === own);
    expect(allowed, `${file} imports @/${target}`).toBe(true);
  }
});

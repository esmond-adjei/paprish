import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, test } from "vitest";

// Text sizes come from the type scale; older code still holds raw sizes, and this budget only goes down.
const SRC = new URL(".", import.meta.url).pathname;
const RAW_SIZE = /\btext-\[\d+(?:\.\d+)?px\]/g;
const SYSTEM = ["components/ui/", "app/design/"];
const BUDGET = 2;

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
  );

const sizes = files(SRC)
  .filter((f) => !f.endsWith(".test.ts"))
  .map((f) => [relative(SRC, f), readFileSync(f, "utf8").match(RAW_SIZE)?.length ?? 0] as const);

test("the design system uses only the type scale", () => {
  const raw = sizes.filter(([f, n]) => n > 0 && SYSTEM.some((s) => f.startsWith(s)));
  expect(raw).toEqual([]);
});

test("raw text sizes elsewhere never grow", () => {
  const total = sizes.reduce((sum, [, n]) => sum + n, 0);
  expect(total).toBeLessThanOrEqual(BUDGET);
});

// The theme defines only these radii; any other `rounded-*` class silently draws square corners.
const RADIUS = /\brounded(?:-[trblse]{1,2})?-([a-z0-9]+)(?![\w[-])/g;
const RADII = new Set(["xs", "sm", "md", "lg", "full", "none"]);

test("corners use a radius the theme defines", () => {
  const unknown = files(SRC)
    .filter((f) => !f.endsWith(".test.ts"))
    .flatMap((f) =>
      [...readFileSync(f, "utf8").matchAll(RADIUS)]
        .filter((m) => !RADII.has(m[1] ?? ""))
        .map((m) => `${relative(SRC, f)}: ${m[0]}`),
    );
  expect(unknown).toEqual([]);
});

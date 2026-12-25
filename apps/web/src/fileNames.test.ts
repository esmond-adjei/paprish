import { execFileSync } from "node:child_process";
import { expect, test } from "vitest";

test("no two files differ only by case, which Windows and macOS cannot tell apart", () => {
  const names = execFileSync("git", ["ls-files", ":/"], { encoding: "utf8" })
    .split("\n")
    .map((f) => f.replace(/\.(tsx?|mts)$/, ""));
  const seen = new Map<string, string>();
  const clashes = names.filter((name) => {
    const other = seen.get(name.toLowerCase());
    seen.set(name.toLowerCase(), name);
    return other !== undefined && other !== name;
  });
  expect(clashes).toEqual([]);
});

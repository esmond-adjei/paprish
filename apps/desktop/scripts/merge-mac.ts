// Prints the first latest-mac.yml with the second's files added, so the updater finds both architectures.
import { readFileSync } from "node:fs";

const FILES = /^files:\n((?: {2}.*\n)+)/m;
const [first, second] = process.argv.slice(2).map((p) => readFileSync(p, "utf8"));
if (!first || !second) throw new Error("usage: merge-mac.ts <arm64.yml> <x64.yml>");
const more = second.match(FILES)?.[1] ?? "";
process.stdout.write(first.replace(FILES, (all) => all + more));

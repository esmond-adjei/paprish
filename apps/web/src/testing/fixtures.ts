import { readFileSync } from "node:fs";
import type { PaperGraph } from "@/types/papergraph";

const ROOT = new URL("../../../../", import.meta.url);

/** Reads a JSON file by its path from the repository root. */
export const readJson = (path: string) => JSON.parse(readFileSync(new URL(path, ROOT), "utf8"));

export const sample = (): PaperGraph => readJson("fixtures/sample-papergraph.v2.json");

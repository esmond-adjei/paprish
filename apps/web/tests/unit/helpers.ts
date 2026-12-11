import { readFileSync } from "node:fs";
import type { PaperGraph } from "@/types/papergraph";

export const readJson = (path: string) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

export const sample = (): PaperGraph => readJson("../../../../fixtures/sample-papergraph.v2.json");

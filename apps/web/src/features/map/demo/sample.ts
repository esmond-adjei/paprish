import type { PaperGraph } from "@/types/papergraph";
import raw from "../../../../../../fixtures/sample-papergraph.v2.json";

// Shape is enforced by `pnpm typecheck` (scripts/check-fixture.ts); JSON imports lose literal types.
export const sample = raw as unknown as PaperGraph;

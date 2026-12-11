import { branchKey, branchVar } from "@/canvas/palette";
import { branchOf, type GraphIndex } from "@/lib/graph";

/** CSS colour of the branch a node belongs to; the gist uses ink. */
export function nodeColour(index: GraphIndex, id: string, part: "line" | "fill" = "line"): string {
  const b = branchOf(index, id);
  if (b === null) return "var(--g11)";
  return branchVar(branchKey(index.byId.get(b)?.type), part);
}

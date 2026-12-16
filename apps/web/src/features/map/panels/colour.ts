import { branchOf, type GraphIndex, hueOf } from "@/lib/graph";
import { branchVar } from "@/lib/palette";

/** CSS colour of the branch a node belongs to; the gist uses ink. */
export function nodeColour(index: GraphIndex, id: string, part: "line" | "fill" = "line"): string {
  const b = branchOf(index, id);
  if (b === null) return "var(--g11)";
  return branchVar(hueOf(index, b), part);
}

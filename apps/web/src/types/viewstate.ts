/* Generated from packages/schema by scripts/gen-types.ts. Do not edit; run `make gen`. */

/**
 * Per user, per paper, per view. Kept out of PaperGraph so regenerating a graph never loses a layout.
 */
export interface ViewState {
  paper_id: string;
  graph_version: number;
  view: "mind" | "layers" | "argument" | "citations" | "stack3d" | "reader";
  pivot_id?: string | null;
  positions?: {
    /**
     * @minItems 3
     * @maxItems 3
     */
    [k: string]: [number, number, number];
  };
  pinned?: string[];
  collapsed?: string[];
  camera?: {
    [k: string]: number;
  };
}

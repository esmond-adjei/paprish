/* Generated from packages/schema by scripts/gen-types.ts. Do not edit; run `make gen`. */

/**
 * This interface was referenced by `PaperGraph`'s JSON-Schema
 * via the `definition` "NodeType".
 */
export type NodeType =
  | "gist"
  | "question"
  | "claim"
  | "method"
  | "result"
  | "limitation"
  | "definition"
  | "prior_work"
  | "figure";
/**
 * This interface was referenced by `PaperGraph`'s JSON-Schema
 * via the `definition` "VerificationStatus".
 */
export type VerificationStatus =
  "unverified" | "verified" | "partial" | "failed" | "not_applicable";
/**
 * This interface was referenced by `PaperGraph`'s JSON-Schema
 * via the `definition` "EdgeType".
 */
export type EdgeType =
  | "contains"
  | "supports"
  | "contradicts"
  | "mitigates"
  | "builds_on"
  | "departs_from"
  | "compared_with"
  | "illustrates";

export interface PaperGraph {
  schema_version?: "2.0";
  profile?: "research_paper";
  paper: PaperMeta;
  root_id: string;
  nodes: Node[];
  edges: Edge[];
  provenance: Provenance;
}
/**
 * This interface was referenced by `PaperGraph`'s JSON-Schema
 * via the `definition` "PaperMeta".
 */
export interface PaperMeta {
  id: string;
  title: string;
  authors?: string[];
  year?: number | null;
  venue?: string | null;
  arxiv_id?: string | null;
  doi?: string | null;
  pdf_sha256?: string | null;
  page_count?: number | null;
}
/**
 * This interface was referenced by `PaperGraph`'s JSON-Schema
 * via the `definition` "Node".
 */
export interface Node {
  id: string;
  type: NodeType;
  /**
   * Short text drawn on the canvas
   */
  label: string;
  /**
   * One or two sentences shown when expanded
   */
  summary?: string | null;
  importance: number;
  /**
   * Grouping node made for the views; has no source
   */
  synthetic?: boolean;
  /**
   * New in this paper
   */
  contribution?: boolean;
  spans?: SourceSpan[];
  verification?: Verification;
  metrics?: Metric[];
  /**
   * Hyperparameters and other plain facts
   */
  attributes?: {
    [k: string]: number | string;
  };
  reference?: Reference | null;
  artifact_kind?: ("figure" | "table" | "equation") | null;
  tags?: string[];
}
/**
 * This interface was referenced by `PaperGraph`'s JSON-Schema
 * via the `definition` "SourceSpan".
 */
export interface SourceSpan {
  /**
   * Verbatim text from the parsed document, copied by code
   */
  quote: string;
  page: number;
  section?: string | null;
  /**
   * Ids from the parsed document, e.g. 's0142'
   */
  sentence_ids?: string[];
  /**
   * For highlighting in the PDF reader
   */
  bboxes?: BBox[];
  /**
   * e.g. 'Table 2', 'Equation 1'
   */
  figure_ref?: string | null;
  char_start?: number | null;
  char_end?: number | null;
}
/**
 * A rectangle on one PDF page, in PDF points, origin top left.
 *
 * This interface was referenced by `PaperGraph`'s JSON-Schema
 * via the `definition` "BBox".
 */
export interface BBox {
  page: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/**
 * This interface was referenced by `PaperGraph`'s JSON-Schema
 * via the `definition` "Verification".
 */
export interface Verification {
  status?: VerificationStatus;
  /**
   * 1.0 = exact match in the parsed text
   */
  quote_match?: number | null;
  /**
   * Judge score that the quote supports the label
   */
  support?: number | null;
  numbers_checked?: boolean | null;
  note?: string | null;
}
/**
 * This interface was referenced by `PaperGraph`'s JSON-Schema
 * via the `definition` "Metric".
 */
export interface Metric {
  name: string;
  value: number;
  unit?: string | null;
  dataset?: string | null;
  higher_is_better?: boolean | null;
  baseline_name?: string | null;
  baseline_value?: number | null;
  span?: SourceSpan | null;
}
/**
 * This interface was referenced by `PaperGraph`'s JSON-Schema
 * via the `definition` "Reference".
 */
export interface Reference {
  title?: string | null;
  authors?: string[];
  authors_display?: string | null;
  year?: number | null;
  venue?: string | null;
  ref_label?: string | null;
  doi?: string | null;
  arxiv_id?: string | null;
  url?: string | null;
  /**
   * Lane in the citation view, e.g. 'Convolutional models'
   */
  theme?: string | null;
}
/**
 * This interface was referenced by `PaperGraph`'s JSON-Schema
 * via the `definition` "Edge".
 */
export interface Edge {
  id: string;
  source: string;
  target: string;
  type: EdgeType;
  confidence?: number;
  /**
   * One line on why the edge exists
   */
  rationale?: string | null;
  /**
   * Text that states the relation, when there is one
   */
  spans?: SourceSpan[];
}
/**
 * This interface was referenced by `PaperGraph`'s JSON-Schema
 * via the `definition` "Provenance".
 */
export interface Provenance {
  pipeline_version: string;
  model?: string | null;
  prompt_version?: string | null;
  created_at?: string | null;
  hand_built?: boolean;
  /**
   * Organised but not yet checked or linked to cited works
   */
  draft?: boolean;
}

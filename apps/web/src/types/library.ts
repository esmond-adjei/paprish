/* Generated from packages/schema by scripts/gen-types.ts. Do not edit; run `make gen`. */

/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "PaperStatus".
 */
export type PaperStatus = "fetching" | "parsing" | "extracting" | "verifying" | "ready" | "failed";

/**
 * Bundles the API records into one JSON Schema for TypeScript generation; never sent on the wire.
 */
export interface LibraryContract {
  paper: PaperRecord;
  created: PaperCreated;
  event: JobEvent;
  arxiv: ArxivRequest;
  annotation: Annotation;
  annotation_in: AnnotationIn;
  annotation_patch: AnnotationPatch;
  paper_patch: PaperPatch;
  glossary: Glossary;
  map_version: MapVersion;
  app_status: AppStatus;
  model_update: ModelUpdate;
  auto_map_update: AutoMapUpdate;
  build: BuildRequest;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "PaperRecord".
 */
export interface PaperRecord {
  id: string;
  title: string;
  authors?: string[];
  year?: number | null;
  venue?: string | null;
  arxiv_id?: string | null;
  source: "upload" | "arxiv" | "sample";
  status: PaperStatus;
  error?: string | null;
  page_count?: number | null;
  has_pdf?: boolean;
  has_document?: boolean;
  /**
   * Newest stored graph, None until one exists
   */
  graph_version?: number | null;
  /**
   * The running job, if any
   */
  job_id?: string | null;
  progress?: JobEvent | null;
  created_at: string;
  updated_at: string;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "JobEvent".
 */
export interface JobEvent {
  stage: string;
  percent: number;
  message?: string;
  status?: "running" | "done" | "failed";
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "PaperCreated".
 */
export interface PaperCreated {
  paper: PaperRecord;
  /**
   * None when the paper was already in the library
   */
  job_id: string | null;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ArxivRequest".
 */
export interface ArxivRequest {
  /**
   * An arXiv id or any arxiv.org link: abs, pdf or html
   */
  url: string;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "Annotation".
 */
export interface Annotation {
  kind?: "highlight" | "note";
  page: number;
  bboxes?: BBox[];
  /**
   * The highlighted text
   */
  quote?: string | null;
  color?: "yellow" | "red" | "green" | "blue" | "purple" | "orange" | "gray";
  comment?: string;
  /**
   * A map topic this note is attached to
   */
  node_id?: string | null;
  id: string;
  paper_id: string;
  created_at: string;
  updated_at: string;
}
/**
 * A rectangle on one PDF page, in PDF points, origin top left.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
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
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "AnnotationIn".
 */
export interface AnnotationIn {
  kind?: "highlight" | "note";
  page: number;
  bboxes?: BBox[];
  /**
   * The highlighted text
   */
  quote?: string | null;
  color?: "yellow" | "red" | "green" | "blue" | "purple" | "orange" | "gray";
  comment?: string;
  /**
   * A map topic this note is attached to
   */
  node_id?: string | null;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "AnnotationPatch".
 */
export interface AnnotationPatch {
  color?: ("yellow" | "red" | "green" | "blue" | "purple" | "orange" | "gray") | null;
  comment?: string | null;
  node_id?: string | null;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "PaperPatch".
 */
export interface PaperPatch {
  title: string;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "Glossary".
 */
export interface Glossary {
  terms: Term[];
  model?: string | null;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "Term".
 */
export interface Term {
  /**
   * As the reader should see it, e.g. 'Scaled dot-product attention'
   */
  term: string;
  /**
   * Spellings that occur in the paper, abbreviations included
   *
   * @minItems 1
   */
  forms: [string, ...string[]];
  /**
   * Written by the model, not a quote
   */
  meaning: string;
  /**
   * The sentence that explains it best
   */
  sentence_id?: string | null;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "MapVersion".
 */
export interface MapVersion {
  version: number;
  model?: string | null;
  created_at: string;
}
/**
 * What the settings page shows: which services answer, and the model that builds maps.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "AppStatus".
 */
export interface AppStatus {
  database: boolean;
  /**
   * GROBID; without it parsing is plainer
   */
  parser: boolean;
  /**
   * The chosen model is offered by a provider that answers
   */
  model_ready: boolean;
  model: string;
  choices: ModelChoice[];
  /**
   * Build the map as soon as a paper is added
   */
  auto_map?: boolean;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ModelChoice".
 */
export interface ModelChoice {
  /**
   * provider:model
   */
  ref: string;
  name: string;
  provider: string;
  /**
   * Runs on the user's own server, so it costs nothing per paper
   */
  local: boolean;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ModelUpdate".
 */
export interface ModelUpdate {
  model: string;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "AutoMapUpdate".
 */
export interface AutoMapUpdate {
  auto_map: boolean;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "BuildRequest".
 */
export interface BuildRequest {
  /**
   * Papers to build maps for, in this order
   *
   * @minItems 1
   * @maxItems 500
   */
  ids: [string, ...string[]];
}

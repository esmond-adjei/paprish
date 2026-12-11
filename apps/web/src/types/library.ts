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

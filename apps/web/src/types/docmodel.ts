/* Generated from packages/schema by scripts/gen-types.ts. Do not edit; run `make gen`. */

export interface DocModel {
  parser: "grobid" | "pdfium" | "local";
  title?: string | null;
  authors?: string[];
  pages: PageInfo[];
  sections?: Section[];
  sentences: Sentence[];
  bibliography?: BibEntry[];
  citations?: Citation[];
  figures?: FigureInfo[];
}
/**
 * This interface was referenced by `DocModel`'s JSON-Schema
 * via the `definition` "PageInfo".
 */
export interface PageInfo {
  n: number;
  width: number;
  height: number;
}
/**
 * This interface was referenced by `DocModel`'s JSON-Schema
 * via the `definition` "Section".
 */
export interface Section {
  id: string;
  title: string;
  /**
   * Numbering as printed, e.g. '3.2.1'
   */
  n?: string | null;
  level?: number;
  page: number;
  y?: number;
  sentence_ids?: string[];
}
/**
 * This interface was referenced by `DocModel`'s JSON-Schema
 * via the `definition` "Sentence".
 */
export interface Sentence {
  /**
   * Stable within one parse, e.g. 's0042'
   */
  id: string;
  text: string;
  page: number;
  /**
   * Heading title, or 'Abstract'
   */
  section?: string | null;
  section_id?: string | null;
  bboxes?: BBox[];
  /**
   * References this sentence cites
   */
  bib_ids?: string[];
}
/**
 * A rectangle on one PDF page, in PDF points, origin top left.
 *
 * This interface was referenced by `DocModel`'s JSON-Schema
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
 * This interface was referenced by `DocModel`'s JSON-Schema
 * via the `definition` "BibEntry".
 */
export interface BibEntry {
  /**
   * GROBID id, e.g. 'b12'
   */
  id: string;
  /**
   * How the paper cites it, e.g. '[13]'
   */
  label?: string | null;
  title?: string | null;
  authors?: string[];
  year?: number | null;
  venue?: string | null;
  doi?: string | null;
  arxiv_id?: string | null;
  /**
   * The reference as printed, when the parser keeps it
   */
  raw?: string | null;
  bboxes?: BBox[];
}
/**
 * This interface was referenced by `DocModel`'s JSON-Schema
 * via the `definition` "Citation".
 */
export interface Citation {
  /**
   * None when the marker could not be matched to a reference
   */
  bib_id: string | null;
  /**
   * The marker as printed, e.g. '[13]'
   */
  text: string;
  sentence_id?: string | null;
  bboxes?: BBox[];
}
/**
 * This interface was referenced by `DocModel`'s JSON-Schema
 * via the `definition` "FigureInfo".
 */
export interface FigureInfo {
  id: string;
  /**
   * e.g. 'Figure 1', 'Table 2'
   */
  label: string;
  kind?: "figure" | "table";
  caption?: string | null;
  page: number;
  bboxes?: BBox[];
}

import type { Node } from "@/types/papergraph";
import { TYPE_LABEL } from "./graph";

const STATUS: Record<string, string> = {
  verified: "verified",
  partial: "partly verified",
  unverified: "not verified",
  failed: "failed verification",
};

/** The sentence the live region reads, e.g. "Result, 28.4 BLEU English to German, verified". */
export function announce(n: Node, shown = true, where = "the mind map"): string {
  const parts = [TYPE_LABEL[n.type], n.label];
  const status = n.verification?.status && STATUS[n.verification.status];
  if (status && !n.synthetic) parts.push(status);
  if (!shown) parts.push(`not shown in ${where}`);
  return parts.join(", ");
}

export function statusText(n: Node): string | null {
  const s = n.verification?.status;
  return s && !n.synthetic ? (STATUS[s] ?? null) : null;
}

// A first-page footnote the parser folded into a heading, such as "I. INTRODUCTION This paper has been submitted to...".
const PUBLICATION_NOTE =
  /\s+(?:This (?:paper|work|article|manuscript|research)\b|Manuscript received\b|Accepted\b|Submitted to\b|Preprint\b|Copyright\b|©|\*?Corresponding author\b|Published in\b|To appear in\b).*$/i;

export function cleanSection(title: string): string {
  const m = PUBLICATION_NOTE.exec(title);
  // A note is a sentence; a short tail such as "Why This Work Matters" is the heading itself.
  if (!m || m[0].trim().split(/\s+/).length < 6 || !title.slice(0, m.index).trim()) return title;
  return title.slice(0, m.index).trim();
}

export function spanPlace(span: {
  page: number;
  section?: string | null;
  figure_ref?: string | null;
}): string {
  return [`Page ${span.page}`, span.section && cleanSection(span.section), span.figure_ref]
    .filter(Boolean)
    .join(", ");
}

export function formatNumber(v: number): string {
  return Number.isInteger(v)
    ? v.toLocaleString("en")
    : v.toLocaleString("en", { maximumFractionDigits: 3 });
}

export function paperMeta(p: {
  authors?: string[];
  venue?: string | null;
  year?: number | null;
}): string {
  const first = p.authors?.[0];
  const who = first ? `${first}${(p.authors?.length ?? 0) > 1 ? " et al." : ""}` : null;
  return [who, p.venue, p.year].filter(Boolean).join(", ");
}

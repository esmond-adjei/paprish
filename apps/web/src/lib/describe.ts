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

export function spanPlace(span: {
  page: number;
  section?: string | null;
  figure_ref?: string | null;
}): string {
  return [`Page ${span.page}`, span.section, span.figure_ref].filter(Boolean).join(", ");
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

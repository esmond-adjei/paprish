import type { Term } from "@/types/library";

export interface TermHit {
  /** Index into the list of terms. */
  term: number;
  start: number;
  end: number;
}

// "IoU" or "BC" must not match "iou" or "bc"; ordinary words may start a sentence.
const exactCase = (form: string) => /^\S\S*\p{Lu}/u.test(form) && !form.includes(" ");

const pattern = (form: string) =>
  form
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\s+/g, "\\s+")
    .replace(/[-\u2010-\u2013]/g, "[-\\u2010-\\u2013]");

/** The first use of each term in a page's text; longer spellings win, and `skip` rejects places to leave alone. */
export function firstUses(
  text: string,
  terms: Term[],
  skip: (hit: TermHit) => boolean = () => false,
): TermHit[] {
  const forms = terms
    .flatMap((t, term) => t.forms.map((form) => ({ form, term, exact: exactCase(form) })))
    .sort((a, b) => b.form.length - a.form.length);
  if (!forms.length) return [];
  const any = new RegExp(
    `(?<![\\p{L}\\p{N}])(?:${forms.map((f) => `(${pattern(f.form)})`).join("|")})(?:e?s)?(?![\\p{L}\\p{N}])`,
    "giu",
  );
  const seen = new Set<number>();
  const out: TermHit[] = [];
  for (const m of text.matchAll(any)) {
    const at = m.findIndex((g, i) => i > 0 && g !== undefined);
    const form = forms[at - 1];
    if (!form || seen.has(form.term) || (form.exact && !m[0].startsWith(form.form))) continue;
    const hit = { term: form.term, start: m.index, end: m.index + m[0].length };
    if (skip(hit)) continue;
    seen.add(form.term);
    out.push(hit);
  }
  return out;
}

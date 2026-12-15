import type { AssistantStep } from "@/types/library";

export type LookUpKind = "library" | "passages" | "web" | "read" | "other";

export interface LookUp {
  kind: LookUpKind;
  /** The paper read, the words searched for, or the whole label when it is none of these. */
  subject: string;
  step: AssistantStep;
}

// Steps are saved as plain sentences, written by `Shelf.label` in the pipeline's assistant.py.
const LABELS: [LookUpKind, RegExp][] = [
  ["library", /^Listed the papers(?: (.+))?$/],
  ["passages", /^Searched the papers for "(.*)"$/],
  ["web", /^Searched arXiv and OpenAlex for "(.*)"$/],
  ["read", /^Read the map of "(.*)"$/],
  ["read", /^Read \d+ sentences of "(.*)"$/],
];

export function lookUpOf(step: AssistantStep): LookUp {
  for (const [kind, label] of LABELS) {
    const match = step.label.match(label);
    if (match) return { kind, subject: match[1] ?? "", step };
  }
  return { kind: "other", subject: step.label, step };
}

/** Look-ups of one kind in a row, as one stop on the way to the answer. */
export function stopsOf(steps: AssistantStep[]): LookUp[][] {
  const stops: LookUp[][] = [];
  for (const look of steps.map(lookUpOf)) {
    const last = stops.at(-1);
    if (last && look.kind !== "other" && last[0]?.kind === look.kind) last.push(look);
    else stops.push([look]);
  }
  return stops;
}

/** Whether a paper had something to give: its map, or its sentences. */
export const gave = ({ step }: LookUp) =>
  Boolean(step.result) && !step.error && step.result !== "No map yet";

/** A spine's height from its title, so a paper looks the same on every shelf. */
export function heightOf(title: string): number {
  let hash = 0;
  for (const ch of title) hash = (hash * 31 + ch.charCodeAt(0)) % 9973;
  return 20 + (hash % 5) * 2;
}

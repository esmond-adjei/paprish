import { type BranchKey, branchKey } from "@/canvas/palette";
import { branchOf, type GraphIndex, isFailed } from "@/lib/graph";
import type { Annotation, BBox } from "@/types/library";

export const COLOURS = ["yellow", "red", "green", "blue", "purple"] as const;
export type Colour = NonNullable<Annotation["color"]>;

/** Set per page colour in globals.css. */
export const ink = (key: BranchKey | Colour) => `var(--hl-${key})`;
const edge = (key: BranchKey | Colour) => `var(--hl-${key}-edge)`;

export interface Mark {
  key: string;
  kind: "map" | "own";
  /** Node id for a map mark, annotation id for the reader's own. */
  id: string;
  /** Which filter shows or hides it. */
  group: string;
  colour: string;
  /** A stronger shade of the colour, for outlines. */
  edge: string;
  label: string;
  quote: string;
  page: number;
  boxes: BBox[];
  importance: number;
}

export interface Group {
  key: string;
  label: string;
  colour: string;
  count: number;
}

export const OWN = "own";

/** Topics at least this important count as main points. */
export const MAIN = 0.7;

const GROUP_LABEL: Record<BranchKey, string> = {
  question: "Question",
  claim: "Claims",
  method: "Method",
  result: "Results",
  limitation: "Limits",
  definition: "Terms",
  other: "Prior work",
};

const inOrder = (a: Mark, b: Mark) =>
  a.page - b.page || (a.boxes[0]?.y0 ?? 0) - (b.boxes[0]?.y0 ?? 0);

export function mapMarks(index: GraphIndex, hideFailed: boolean): Mark[] {
  const out: Mark[] = [];
  for (const n of index.graph.nodes) {
    if (n.synthetic || (hideFailed && isFailed(n))) continue;
    const branch = branchOf(index, n.id);
    // The gist has no branch of its own; it is the paper's main claim.
    const key = branch ? branchKey(index.byId.get(branch)?.type) : "claim";
    n.spans?.forEach((s, i) => {
      const boxes = s.bboxes ?? [];
      if (!boxes.length) return;
      out.push({
        key: `${n.id}:${i}`,
        kind: "map",
        id: n.id,
        group: key,
        colour: ink(key),
        edge: edge(key),
        label: n.label,
        quote: s.quote,
        page: boxes[0]?.page ?? s.page,
        boxes,
        importance: n.importance,
      });
    });
  }
  return out.sort(inOrder);
}

export function ownMarks(annotations: Annotation[]): Mark[] {
  return annotations
    .map((a) => ({
      key: a.id,
      kind: "own" as const,
      id: a.id,
      group: OWN,
      colour: ink(a.color ?? "yellow"),
      edge: edge(a.color ?? "yellow"),
      label: a.comment ?? "",
      quote: a.quote ?? "",
      page: a.page,
      boxes: a.bboxes ?? [],
      importance: 1,
    }))
    .sort(inOrder);
}

export function groupsOf(marks: Mark[]): Group[] {
  const groups = new Map<string, Group>();
  for (const m of marks) {
    const g = groups.get(m.group);
    if (g) g.count++;
    else
      groups.set(m.group, {
        key: m.group,
        label: GROUP_LABEL[m.group as BranchKey] ?? m.group,
        colour: m.colour,
        count: 1,
      });
  }
  return [...groups.values()];
}

/** The reader's highlights and notes as Markdown, in page order. */
export function notesAsMarkdown(title: string, annotations: Annotation[]): string {
  const parts = ownMarks(annotations).map((m) => {
    const quote = m.quote ? `> ${m.quote} (page ${m.page})` : `Page ${m.page}`;
    return m.label ? `${quote}\n\n${m.label}` : quote;
  });
  return `# ${title}\n\n${parts.join("\n\n---\n\n")}\n`;
}

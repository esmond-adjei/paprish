import type { Tone } from "@/components/ui/Badge";

export type MapState = "ready" | "none" | "mapping" | "failed";

export interface MockPaper {
  id: string;
  title: string;
  authors: string;
  year: number;
  venue: string;
  pages: number;
  added: string;
  map: MapState;
  progress?: number;
  folder: string | null;
  /** True while details are being looked up for a dropped PDF. */
  reading?: boolean;
}

/** No map is the normal state, so it shows nothing. */
export const MAP_BADGE: Record<MapState, [Tone, string] | null> = {
  ready: ["success", "Map ready"],
  none: null,
  mapping: ["accent", "Mapping"],
  failed: ["danger", "Failed"],
};

export const PAPERS: MockPaper[] = [
  {
    id: "p1",
    title: "Learning Robot Metareasoning: Adaptive Computation Budgets for Real-Time Control",
    authors: "Magrino et al.",
    year: 2026,
    venue: "Robotics: Science and Systems",
    pages: 14,
    added: "Today",
    map: "ready",
    folder: "edge-intelligence",
  },
  {
    id: "p2",
    title: "Serve Now or Improve Later? Scheduling Self-Evolution in Online Agent Systems",
    authors: "Wei et al.",
    year: 2026,
    venue: "arXiv",
    pages: 21,
    added: "Today",
    map: "mapping",
    progress: 0.62,
    folder: "edge-intelligence",
  },
  {
    id: "p3",
    title: "Hierarchical Adaptive Control for Real-Time Dynamic Inference at the Edge",
    authors: "Dagliero et al.",
    year: 2026,
    venue: "arXiv",
    pages: 8,
    added: "Today",
    map: "none",
    folder: "edge-intelligence",
  },
  {
    id: "p4",
    title: "Guarded Deep Reinforcement Learning for SLA Latency and Energy Aware Task Scheduling",
    authors: "Ahmed et al.",
    year: 2026,
    venue: "Discover Computing",
    pages: 41,
    added: "Today",
    map: "none",
    folder: "edge-intelligence",
  },
  {
    id: "p5",
    title: "Edge Intelligence: Architectures, Challenges, and Applications",
    authors: "Xu et al.",
    year: 2020,
    venue: "arXiv",
    pages: 33,
    added: "Today",
    map: "failed",
    folder: "MPHIL",
  },
  {
    id: "p6",
    title: "Diffusion Policy: Visuomotor Policy Learning via Action Diffusion",
    authors: "Chi et al.",
    year: 2023,
    venue: "RSS",
    pages: 16,
    added: "Yesterday",
    map: "ready",
    folder: null,
  },
  {
    id: "p7",
    title: "A Proof of CSP Dichotomy Conjecture",
    authors: "Zhuk",
    year: 2017,
    venue: "FOCS",
    pages: 83,
    added: "Yesterday",
    map: "none",
    folder: "CSPs",
  },
  {
    id: "p8",
    title: "Attention Is All You Need",
    authors: "Vaswani et al.",
    year: 2017,
    venue: "NeurIPS",
    pages: 15,
    added: "11 Dec",
    map: "ready",
    folder: null,
  },
  {
    id: "p9",
    title: "Exploring the Limits of Language Modeling",
    authors: "Jozefowicz et al.",
    year: 2016,
    venue: "arXiv",
    pages: 11,
    added: "11 Dec",
    map: "none",
    folder: null,
  },
];

export interface MockFolder {
  name: string;
  count: number;
  children?: MockFolder[];
}

export const FOLDERS: MockFolder[] = [
  { name: "CSPs", count: 2 },
  { name: "MPHIL", count: 15, children: [{ name: "edge-intelligence", count: 12 }] },
];

export const ABSTRACT =
  "Robots that plan in real time must decide how much computation each decision deserves. We learn a metareasoning policy that sets the computation budget per control step from the state of the task, spending more on hard moments and less on easy ones. Across manipulation and navigation benchmarks the learned budgets keep success rates within two points of a fixed large budget while using 41 percent less compute on average.";

export interface MockHighlight {
  text: string;
  page: number;
  kind: string;
  colour: string;
  own?: boolean;
}

export const HIGHLIGHTS: MockHighlight[] = [
  {
    text: "The budget adapts to the difficulty of each input rather than to the average.",
    page: 2,
    kind: "Claim",
    colour: "claim",
  },
  {
    text: "We frame budget selection as a contextual bandit over a small set of planner settings.",
    page: 4,
    kind: "Method",
    colour: "method",
  },
  {
    text: "Success stays within two points of the fixed large budget.",
    page: 9,
    kind: "Result",
    colour: "result",
  },
  {
    text: "Budgets were tuned in simulation; transfer to hardware is untested.",
    page: 12,
    kind: "Limitation",
    colour: "limitation",
    own: true,
  },
];

/** Details the mockup "finds" for dropped PDFs, standing in for an arXiv or DOI lookup. */
export const FOUND: Pick<MockPaper, "title" | "authors" | "year" | "venue" | "pages">[] = [
  {
    title: "Anytime Planning with Learned Stopping Rules",
    authors: "Okafor et al.",
    year: 2025,
    venue: "CoRL",
    pages: 12,
  },
  {
    title: "Energy-Aware Inference Scheduling on Heterogeneous Edge Devices",
    authors: "Lindqvist et al.",
    year: 2024,
    venue: "IEEE Transactions on Mobile Computing",
    pages: 18,
  },
  {
    title: "When to Think: Budgeted Reasoning for Embodied Agents",
    authors: "Haddad et al.",
    year: 2026,
    venue: "arXiv",
    pages: 22,
  },
];

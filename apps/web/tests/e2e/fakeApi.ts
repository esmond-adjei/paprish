import { readFileSync } from "node:fs";
import type { Page, Route } from "@playwright/test";
import type { DocModel } from "@/types/docmodel";
import type {
  AgentConnection,
  Annotation,
  AppStatus,
  Card,
  CardAnswer,
  ChatMessage,
  ChatThread,
  DuplicateGroup,
  Glossary,
  Lens,
  LibraryAnswer,
  LibraryThread,
  MapEdit,
  Note,
  PaperRecord,
  ProviderConnection,
  ProviderModel,
  SpeechPart,
  ZoteroImport,
  ZoteroStatus,
} from "@/types/library";
import type { PaperGraph } from "@/types/papergraph";

const LINE = "We present a faster sorting method today.";
const CITING = "Sorting was studied before [1] at length.";
// 12 pt text on a 14 pt grid from y 700, matching the PDF below.
const DOT_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

export const lineBox = (line: number, page = 1) => ({
  page,
  x0: 72,
  y0: 81 + 14 * line,
  x1: 330,
  y1: 95 + 14 * line,
});

/** A two-page PDF drawn by hand, so no real paper is in the repository. */
function pdf(): Buffer {
  const content = (lines: string[]) => {
    const s = `BT /F1 12 Tf 14 TL 72 700 Td ${lines.map((l) => `(${l}) Tj`).join(" T* ")} ET`;
    return `<< /Length ${s.length} >>\nstream\n${s}\nendstream`;
  };
  const page = (body: number) =>
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${body} 0 R /Resources << /Font << /F1 7 0 R >> >> >>`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
    page(5),
    page(6),
    content([LINE, CITING, "Plain words for the reader to select."]),
    content(["The second page has a result."]),
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const at = objects.map((o, i) => {
    const offset = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return offset;
  });
  const xref = out.length;
  out += `xref\n0 ${at.length + 1}\n0000000000 65535 f \n`;
  out += at.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${at.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

const doc: DocModel = {
  parser: "grobid",
  pages: [1, 2].map((n) => ({ n, width: 612, height: 792 })),
  sections: [
    { id: "h1", title: "Introduction", n: "1", level: 1, page: 1, y: 80, sentence_ids: [] },
    { id: "h1a", title: "Background", n: "1.1", level: 2, page: 1, y: 300, sentence_ids: [] },
    { id: "h2", title: "Results", n: "2", level: 1, page: 2, y: 80, sentence_ids: [] },
  ],
  sentences: [{ id: "s1", section_id: "h2", text: "", page: 2, bboxes: [lineBox(0, 2)] }],
  bibliography: [
    {
      id: "b0",
      title: "Fast sorts",
      authors: ["Grace Hopper"],
      year: 1952,
      arxiv_id: "1234.56789",
      bboxes: [lineBox(0, 2)],
    },
  ],
  citations: [{ bib_id: "b0", text: "[1]", bboxes: [{ ...lineBox(1), x0: 200, x1: 240 }] }],
  figures: [
    {
      id: "fig_0",
      label: "Figure 1",
      kind: "figure",
      caption: "Time against input size.",
      page: 2,
      bboxes: [{ page: 2, x0: 72, y0: 200, x1: 330, y1: 320 }],
    },
  ],
};

const glossary: Glossary = {
  terms: [
    {
      term: "Sorting",
      forms: ["sorting", "sorting method"],
      meaning: "Putting items in order.",
      sentence_id: "s1",
    },
  ],
};

function graph(version: number): PaperGraph {
  const g: PaperGraph = JSON.parse(
    readFileSync(
      new URL("../../../../fixtures/sample-papergraph.v2.json", import.meta.url),
      "utf8",
    ),
  );
  const root = g.nodes.find((n) => n.id === g.root_id);
  if (root) root.label = `Map version ${version}`;
  for (const n of g.nodes) for (const s of n.spans ?? []) s.bboxes = [];
  const place = (id: string, box: ReturnType<typeof lineBox>) => {
    const span = g.nodes.find((n) => n.id === id)?.spans?.[0];
    if (span) Object.assign(span, { page: box.page, bboxes: [box] });
  };
  place("q1", lineBox(0));
  place("r2", lineBox(0, 2));
  return g;
}

export const paper = (over: Partial<PaperRecord> = {}): PaperRecord => ({
  id: "p1",
  title: "A small paper",
  authors: ["Ada Lovelace"],
  year: 2012,
  source: "upload",
  status: "ready",
  page_count: 2,
  has_pdf: true,
  has_document: true,
  graph_version: 1,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  ...over,
});

export const card = (over: Partial<Card> & { id: string }): Card => ({
  kind: "term",
  prompt: "Putting every item into its right order.",
  answer: "Sorting",
  accept: ["Sorting"],
  paper: { id: "p1", title: "A small paper" },
  by: "model",
  ...over,
});

/** One card of every kind, answered from the hand-drawn PDF. */
export const everyKind = (): Card[] => {
  const span = (quote: string, line: number) => ({
    quote,
    page: 1,
    sentence_ids: [`s${line + 1}`],
    bboxes: [lineBox(line)],
  });
  return [
    card({
      id: "ink",
      kind: "redacted",
      prompt: "What is under the ink?",
      passage: LINE,
      answer: "faster",
      accept: ["faster"],
      spans: [span(LINE, 0)],
    }),
    card({
      id: "result",
      kind: "result",
      prompt: "Sorting was looked at before this paper. How closely?",
      answer: "At length",
      choices: ["Not at all", "At length", "Only once"],
      why: "The paper says so in its second sentence.",
      spans: [span(CITING, 1)],
    }),
    card({
      id: "forgery",
      kind: "forgery",
      prompt: "Which of these was altered?",
      answer: "We present a slower sorting method today.",
      choices: [
        "Sorting was studied before at length.",
        "We present a slower sorting method today.",
        "The second page has a result.",
      ],
      forgery: { choice: 1, was: "faster", now: "slower" },
      spans: [span(LINE, 0)],
    }),
    card({
      id: "link",
      kind: "link",
      prompt: "What does this support?",
      answer: "Sorting can be faster",
      choices: ["Memory is cheap", "Sorting can be faster", "Pivots do not matter"],
      link: {
        source: { id: "r2", label: "Sorts 40 million items in 2.5 s", type: "result" },
        target: { id: "q1", label: "Sorting can be faster", type: "claim" },
        relation: "supports",
        blank: "target",
      },
      why: "Speed is what it shows [s0002][s9999].",
      cites: [{ ...span(CITING, 1), sentence_ids: ["s0002"] }],
      bylines: { "Memory is cheap": "Cortes and Vapnik, 1995" },
    }),
    card({
      id: "figure",
      kind: "figure",
      prompt: "What happens to the time as the list grows?",
      answer: "It grows slowly",
      choices: ["It grows slowly", "It stays flat", "It doubles"],
      figure: { id: "fig_0", label: "Figure 1", page: 1, caption: "Time against length." },
    }),
    card({
      id: "defend",
      kind: "defend",
      prompt: "Your method is fast, but what does it cost?",
      answer: "",
      points: ["It sorts in 2.5 seconds", "It needs twice the memory"],
      spans: [span(CITING, 1)],
    }),
    card({ id: "term" }),
    card({
      id: "versus",
      kind: "versus",
      prompt: "Sorts without a pivot",
      answer: "A small paper",
      choices: ["A small paper", "Other"],
      rivals: [
        { id: "p1", title: "A small paper" },
        { id: "p2", title: "Other" },
      ],
    }),
    card({
      id: "own",
      kind: "own",
      by: "reader",
      prompt: "Why read this?",
      answer: "For the **pivot**.",
    }),
  ];
};

export interface FakeApi {
  /** The downloads voice needs; none is here unless a test says so. */
  speech: SpeechPart[];
  papers: PaperRecord[];
  trash: PaperRecord[];
  /** Groups of duplicates, shown while two or more of their copies are in the library. */
  duplicates: DuplicateGroup[];
  notes: Annotation[];
  /** Each paper's notebook, as saved. */
  notebooks: Record<string, Note>;
  /** Seconds read in each paper, by page. */
  reading: Record<string, Record<string, number>>;
  /** Pictures put in notes so far. */
  pictures: number;
  edits: MapEdit[];
  libraryAnswers: LibraryAnswer[];
  libraryThreads: LibraryThread[];
  /** The map reworded, once asked for; the POSTs that made them. */
  lenses: Partial<Record<Lens["kind"], Lens>>;
  lensMade: number;
  glossary: Glossary | null;
  /** Every card, in the order to ask them. */
  cards: Card[];
  /** Cards the model writes when asked. */
  toWrite: Card[];
  /** Questions the chat makes when asked to quiz the reader. */
  toMake: Card[];
  study: string | null;
  answers: (CardAnswer & { id: string })[];
  status: AppStatus;
  zotero: ZoteroStatus;
  zoteroKey: string | null;
  /** Serve maps as drafts not yet checked. */
  draft: boolean;
  imports: ZoteroImport[];
  folders: string[];
  chat: ChatMessage[];
  chats: ChatThread[];
  /** The paper's own first questions; empty when none could be made. */
  suggestions: string[];
  /** An answer still being written in a conversation, as the server would have it after a reload. */
  writing: { chat: string; text: string; rest: string } | null;
  /** The next answer, cited as page 2's first line; an error message fails it instead. */
  reply: string | { error: string };
  /** Reasoning streamed before the next answer, if any. */
  thinking: string;

  asked: unknown[];
  connections: ProviderConnection[];
  agents: AgentConnection[];
  /** Names an agent lists besides its usual few. */
  moreModels: string[];
  newModels: string[];
  /** Keys sent to find models or connect, in order. */
  keys: (string | null)[];
  /** Makes every call fail as if the server had stopped. */
  down: boolean;
  calls: string[];
}

/** Answers every API call from memory, so browser tests never touch the real library or a model. */
export async function fakeApi(page: Page, papers: PaperRecord[]): Promise<FakeApi> {
  const choice = (name: string) => ({ ref: `local:${name}`, name, provider: "local", local: true });
  const part = (id: SpeechPart["id"], size: number): SpeechPart => ({
    id,
    size,
    done: 0,
    state: "absent",
    error: null,
  });
  const api: FakeApi = {
    speech: [part("voice", 120e6), part("dictation", 660e6), part("dictation-europe", 670e6)],
    papers,
    trash: [],
    duplicates: [],
    notes: [],
    notebooks: {},
    reading: {},
    pictures: 0,
    edits: [],
    libraryAnswers: [],
    libraryThreads: [],
    lenses: {},
    lensMade: 0,
    glossary: null,
    cards: [],
    toWrite: [],
    toMake: [],
    study: null,
    answers: [],
    status: {
      database: true,
      reader_ready: true,
      model: "local:small",
      model_ready: true,
      choices: [choice("small"), choice("large")],
      auto_map: false,
    },
    zotero: {
      found: true,
      path: "/home/me/Zotero",
      default_path: "/home/me/Zotero",
      collections: [
        { key: "C1", name: "Networks", items: 65, with_pdf: 8 },
        { key: "C2", name: "CSPs", items: 5, with_pdf: 4 },
      ],
      with_pdf: 12,
      without_pdf: 59,
      imported: 0,
    },
    imports: [],
    zoteroKey: null,
    draft: false,
    folders: [],
    chat: [],
    chats: [],
    suggestions: ["How much faster is the new sort?", "What does it cost in memory?"],
    writing: null,
    reply: "It sorts quickly [s0007].",
    thinking: "",
    asked: [],
    connections: [],
    agents: [],
    moreModels: [],
    newModels: [],
    keys: [],
    down: false,
    calls: [],
  };
  const busy: Partial<PaperRecord> = {
    status: "extracting",
    job_id: "j",
    error: null,
    progress: { stage: "extracting", percent: 40, message: "Read 2 of 5 parts" },
  };

  const told: DuplicateGroup[] = [];
  const deleted: Card[] = [];
  const answer = async (route: Route) => {
    const req = route.request();
    const { pathname, searchParams } = new URL(req.url());
    const method = req.method();
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    if (api.down) return route.abort();
    if (method !== "GET") api.calls.push(`${method} ${pathname}`);

    if (pathname === "/status") return json(api.status);
    if (pathname === "/reading/days") return json([]);
    const speech = pathname.match(/^\/speech\/parts(?:\/([^/]+)(\/stop)?)?$/);
    if (speech) {
      const asked = api.speech.find((s) => s.id === speech[1]);
      if (asked && method === "POST") asked.state = speech[2] ? "absent" : "downloading";
      if (asked && method === "DELETE") Object.assign(asked, { state: "absent", done: 0 });
      return json(api.speech);
    }
    if (pathname === "/speech/health") {
      const has = (id: string) => api.speech.some((s) => s.id === id && s.state === "ready");
      const voice = has("voice");
      return json({
        status: "ok",
        ready: has("dictation"),
        languages: has("dictation") ? ["en"] : [],
        speech: { ready: voice, voice: "af_heart", voices: voice ? ["af_heart", "bm_george"] : [] },
      });
    }
    const deckOf = (id: string) => ({
      cards: api.cards.filter((c) => c.paper.id === id && c.kind !== "versus" && !c.archived),
      daily: api.cards.filter((c) => c.paper.id === id && c.kind === "versus" && !c.archived),
      archived: api.cards.filter((c) => c.paper.id === id && c.archived),
      written: api.calls.includes(`POST /papers/${id}/cards/write`),
    });
    const deck = pathname.match(/^\/papers\/([^/]+)\/cards(\/write)?$/);
    if (deck) {
      const [, id = "", write] = deck;
      if (write) api.cards.push(...api.toWrite.splice(0));
      else if (method === "POST") {
        const made = card({ ...req.postDataJSON(), id: `own${api.cards.length}`, kind: "own" });
        api.cards.unshift(made);
        return json(made, 201);
      }
      return json(deckOf(id));
    }
    if (pathname.startsWith("/cards/")) {
      const [, , id, action] = pathname.split("/");
      const today = searchParams.get("today") ?? "";
      if (id === "daily") {
        const done = api.answers.filter((a) => a.daily && a.day === today).map((a) => a.id);
        const left = api.cards.filter((c) => !done.includes(c.id)).slice(0, 5 - done.length);
        return json({ done: done.length, cards: left });
      }
      if (id === "judgement")
        return json(
          (["guess", "think", "certain"] as const).map((sure) => {
            const of = api.answers.filter((a) => a.sure === sure);
            return { sure, asked: of.length, right: of.filter((a) => a.correct).length };
          }),
        );
      if (action === "restore") {
        const back = deleted.find((x) => x.id === id);
        if (back) api.cards.push(back);
        return json(back);
      }
      const c = api.cards.find((x) => x.id === id);
      if (!c) return json({ detail: "No such card" }, 404);
      if (method === "PATCH") return json(Object.assign(c, req.postDataJSON()));
      if (method === "DELETE") {
        deleted.push(c);
        api.cards = api.cards.filter((x) => x !== c);
        return route.fulfill({ status: 204 });
      }
      if (action === "defence")
        return json({
          verdict: "fair",
          reply: "Good on speed, but you left out the memory.",
          covered: [true, false],
        });
      const a: CardAnswer = req.postDataJSON();
      api.answers.push({ ...a, id: c.id });
      const days = a.correct ? 3 : 0;
      const due = new Date(Date.parse(a.day) + days * 86_400_000).toISOString().slice(0, 10);
      c.memory = { box: a.correct ? 2 : 0, due, last: a.day, sure: a.sure, correct: a.correct };
      return json(c);
    }
    if (/\/figures\//.test(pathname))
      return route.fulfill({ contentType: "image/png", body: Buffer.from(DOT_PNG, "base64") });
    if (pathname === "/settings/model") {
      api.status.model = req.postDataJSON().model;
      return json(api.status);
    }
    if (pathname === "/settings/chat-model") {
      const model = req.postDataJSON().model;
      const owner = model?.slice(0, model.indexOf(":"));
      const known = api.status.choices.some(
        (c) => c.ref === model || (c.agent && c.ref.startsWith(`${owner}:`)),
      );
      if (model && !known) return json({ detail: "unknown provider" }, 422);
      api.status.chat_model = model;
      return json(api.status);
    }
    if (pathname.startsWith("/settings/agents")) {
      const presets = [
        {
          id: "claude-code",
          label: "Claude Code",
          command: "claude-agent-acp",
          install: "npm install -g claude-agent-acp",
        },
        { id: "opencode", label: "OpenCode", command: "opencode acp" },
        { id: "custom", label: "Another ACP agent", command: "" },
      ];
      const listed = (): void => {
        api.status.choices = [
          ...api.status.choices.filter((c) => !c.agent),
          ...api.agents.map((a) => ({
            ref: `${a.id}:agent`,
            name: a.label,
            provider: "Agent",
            local: true,
            agent: true,
          })),
        ];
        if (
          api.status.chat_model &&
          !api.status.choices.some((c) => c.ref === api.status.chat_model)
        )
          api.status.chat_model = null;
        const mapper = api.status.model.slice(0, api.status.model.indexOf(":"));
        if (!api.status.choices.some((c) => c.ref.startsWith(`${mapper}:`)))
          api.status.model = "local:small";
      };
      const id = pathname.split("/")[3];
      if (pathname.endsWith("/models/seen")) {
        api.newModels = [];
        return route.fulfill({ status: 204 });
      }
      if (pathname.endsWith("/models"))
        return json({
          new: api.newModels,
          agent: id,
          current: "opencode/free",
          options: [
            { value: "default", name: "Default (recommended)" },
            { value: "opencode/free", name: "OpenCode / Free" },
            { value: "ollama/qwen3vl:latest", name: "Ollama / Qwen3 VL" },
            { value: "big-pickle", name: "Big Pickle" },
            ...api.moreModels.map((name) => ({ value: name.toLowerCase(), name })),
          ],
        });
      if (id === "check") {
        const command: string = req.postDataJSON().command;
        if (command.startsWith("missing"))
          return json({ detail: "Could not start missing: it is not installed" }, 502);
        return json({ name: "OpenCode", version: "1.4.0" });
      }
      if (method === "DELETE") {
        api.agents = api.agents.filter((a) => a.id !== id);
        listed();
        return route.fulfill({ status: 204 });
      }
      if (method === "POST" || method === "PUT") {
        const body = req.postDataJSON();
        const agent = {
          id: id ?? body.preset,
          preset: body.preset,
          label: body.label || (presets.find((p) => p.id === body.preset)?.label ?? body.preset),
          command: body.command,
        };
        api.agents = [...api.agents.filter((a) => a.id !== agent.id), agent];
        listed();
      }
      return json({ presets, agents: api.agents });
    }
    if (pathname === "/settings/auto-map") {
      api.status.auto_map = req.postDataJSON().auto_map;
      return json(api.status);
    }
    if (pathname.startsWith("/settings/providers")) {
      const presets = [
        { id: "anthropic", label: "Anthropic", needs_key: true, keys_url: "https://keys.test/" },
        { id: "openai", label: "OpenAI", base_url: "https://api.openai.test/v1", needs_key: true },
        { id: "custom", label: "Other OpenAI-compatible server", needs_key: false },
      ];
      const listed = (): void => {
        api.status.choices = [
          ...api.status.choices.filter((c) => c.local),
          ...api.connections.flatMap((c) =>
            c.models.map((m) => ({
              ref: `${c.id}:${m.id}`,
              name: m.name,
              provider: c.label,
              local: false,
              context_window: m.context_window,
            })),
          ),
        ];
      };
      const out = () => json({ presets, connections: api.connections });
      const id = pathname.split("/")[3];
      if (id === "models") {
        const body = req.postDataJSON();
        api.keys.push(body.api_key);
        if (!body.api_key && !body.connection) return json({ detail: "Add an API key first" }, 502);
        if (body.api_key === "sk-wrong")
          return json({ detail: "The provider turned the key down." }, 502);
        const models: ProviderModel[] = [
          {
            id: "claude-opus-5-5",
            name: "Claude Opus 5.5",
            context_window: 1000000,
            max_output: 128000,
          },
          { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", context_window: 200000 },
        ];
        return json({ models });
      }
      if (method === "DELETE") {
        api.connections = api.connections.filter((c) => c.id !== id);
        listed();
        return route.fulfill({ status: 204 });
      }
      if (method === "POST" || method === "PUT") {
        const body = req.postDataJSON();
        api.keys.push(body.api_key);
        const was = api.connections.find((c) => c.id === (id ?? body.preset));
        const conn: ProviderConnection = {
          id: id ?? body.preset,
          preset: body.preset,
          label: presets.find((p) => p.id === body.preset)?.label ?? body.preset,
          key_hint: body.api_key ? body.api_key.slice(-4) : (was?.key_hint ?? null),
          models: body.models,
        };
        api.connections = [...api.connections.filter((c) => c.id !== conn.id), conn];
        listed();
        return out();
      }
      return out();
    }
    if (pathname === "/zotero") return json(api.zotero);
    if (pathname === "/zotero/folder") {
      if (req.method() === "DELETE") {
        api.zotero = { ...api.zotero, path: api.zotero.default_path ?? "", found: true };
        return json(api.zotero);
      }
      const path: string = req.postDataJSON().path;
      if (!path.includes("Zotero"))
        return route.fulfill({
          status: 422,
          contentType: "application/json",
          body: JSON.stringify({
            detail: `No Zotero library at ${path}. Choose the folder that holds zotero.sqlite.`,
          }),
        });
      api.zotero = { ...api.zotero, path, found: true, with_pdf: 3 };
      return json(api.zotero);
    }
    if (pathname === "/zotero/web") {
      if (method === "DELETE") {
        api.zoteroKey = null;
        return route.fulfill({ status: 204 });
      }
      if (method === "PUT") {
        const key: string = req.postDataJSON().key;
        if (key !== "right-key-123") return json({ detail: "Zotero doesn't know this key." }, 422);
        api.zoteroKey = key;
      }
      return json(
        api.zoteroKey
          ? { ...api.zotero, path: "", account: "grace", with_pdf: 30 }
          : { found: false, path: "", default_path: "/home/me/Zotero" },
      );
    }
    if (pathname === "/zotero/import") {
      const body: ZoteroImport = req.postDataJSON();
      api.imports.push(body);
      api.zotero.imported = 4;
      api.papers.push(
        paper({ id: "z1", title: "From Zotero", source: "zotero", collections: ["CSPs"] }),
      );
      return json({ added: 4, skipped: 0, without_pdf: 1, annotations: 2, failed: [] });
    }
    if (pathname === "/folders") {
      if (method === "POST") api.folders.push(req.postDataJSON().path);
      if (method === "PATCH") {
        const { path, to } = req.postDataJSON();
        const moved = (c: string) =>
          c === path || c.startsWith(`${path} / `) ? to + c.slice(path.length) : c;
        api.folders = api.folders.map(moved);
        for (const p of api.papers) p.collections = (p.collections ?? []).map(moved);
      }
      if (method === "DELETE") {
        const gone = searchParams.get("path") ?? "";
        api.folders = api.folders.filter((f) => f !== gone && !f.startsWith(`${gone} / `));
        const kept = (c: string) => c !== gone && !c.startsWith(`${gone} / `);
        for (const p of api.papers) p.collections = (p.collections ?? []).filter(kept);
      }
      return json([...api.folders].sort());
    }
    if (pathname === "/papers" && method === "GET") return json(api.papers);
    const toTrash = (ids: string[], into: string | null = null) => {
      const gone = api.papers.filter((p) => ids.includes(p.id));
      api.papers = api.papers.filter((p) => !ids.includes(p.id));
      const now = new Date().toISOString();
      api.trash.unshift(...gone.map((p) => ({ ...p, deleted_at: now, merged_into: into })));
    };
    const binned = pathname.match(/^\/trash(?:\/([^/]+))?(?:\/(restore|thumbnail))?$/);
    if (binned) {
      const [, id, action] = binned;
      if (method === "GET") return action ? json({ detail: "None" }, 404) : json(api.trash);
      const p = api.trash.find((x) => x.id === id);
      if (id && !p) return json({ detail: "This paper isn't in the trash" }, 404);
      api.trash = id ? api.trash.filter((x) => x.id !== id) : [];
      if (!p || action !== "restore") return route.fulfill({ status: 204 });
      const back = { ...p, deleted_at: null, merged_into: null };
      api.papers.push(back);
      return json(back);
    }
    if (pathname === "/duplicates") {
      const here = (g: DuplicateGroup) =>
        g.copies.filter((c) => api.papers.some((p) => p.id === c.paper.id));
      return json(api.duplicates.filter((g) => here(g).length === g.copies.length));
    }
    if (pathname === "/duplicates/merge") {
      const { keep, others } = req.postDataJSON();
      toTrash(others, keep);
      return json(api.papers.find((p) => p.id === keep));
    }
    if (pathname === "/duplicates/apart") {
      const { papers, apart } = req.postDataJSON();
      const same = (g: DuplicateGroup) =>
        g.copies
          .map((c) => c.paper.id)
          .sort()
          .join() === [...papers].sort().join();
      if (apart) told.push(...api.duplicates.filter(same));
      api.duplicates = apart
        ? api.duplicates.filter((g) => !same(g))
        : [...api.duplicates, ...told.filter(same)];
      return route.fulfill({ status: 204 });
    }
    if (pathname === "/notes/search") {
      const q = (searchParams.get("q") ?? "").toLowerCase();
      const text = (n: { text?: string; content?: unknown[] }): string =>
        n.text ?? (n.content ?? []).map((c) => text(c as typeof n)).join("");
      const blocks = Object.values(api.notebooks).flatMap((nb) =>
        ((nb.doc.content ?? []) as { content?: unknown[] }[]).map((b, i) => ({
          paper_id: nb.paper_id ?? "",
          kind: "notebook" as const,
          block: i,
          annotation_id: null,
          text: text(b),
        })),
      );
      const marks = api.notes.map((m) => ({
        paper_id: m.paper_id,
        kind: "highlight" as const,
        block: null,
        annotation_id: m.id,
        text: [m.quote, m.comment].filter(Boolean).join("\n"),
      }));
      return json([...blocks, ...marks].filter((h) => h.text.toLowerCase().includes(q)));
    }
    if (pathname === "/notes") return json(Object.values(api.notebooks));
    if (pathname === "/annotations") return json(api.notes);
    if (pathname === "/library/ask") {
      const question: string = req.postDataJSON().question;
      const asked: string | null = req.postDataJSON().thread_id ?? null;
      api.asked.push({ library: question });
      const first = api.papers[0];
      const threadId = asked ?? `lt${api.libraryThreads.length + 1}`;
      const events =
        typeof api.reply !== "string" || !first
          ? [{ kind: "error", text: typeof api.reply === "string" ? "No papers" : api.reply.error }]
          : [
              { kind: "text", text: "Let me look in the papers." },
              { kind: "step", index: 0, step: { label: 'Searched the papers for "sort"' } },
              {
                kind: "step",
                index: 0,
                step: {
                  label: 'Searched the papers for "sort"',
                  result: "3 sentences from 1 paper",
                },
              },
              { kind: "text", text: "One paper sorts fast [1:s0007]." },
              {
                kind: "answer",
                answer: {
                  id: `la${api.asked.length}`,
                  thread_id: threadId,
                  question,
                  created_at: `2026-01-01T00:00:0${api.libraryAnswers.length}Z`,
                  content: `One paper sorts fast [${first.id}:s0007].`,
                  citations: [
                    {
                      paper_id: first.id,
                      title: first.title,
                      sentence_id: "s0007",
                      quote: "Our method sorts faster.",
                      page: 2,
                      bboxes: [lineBox(0, 2)],
                    },
                  ],
                  papers: 1,
                  model: "local:small",
                  steps: [
                    {
                      label: 'Searched the papers for "sort"',
                      result: "3 sentences from 1 paper",
                      detail: "A small paper\nOur method sorts faster.",
                    },
                  ],
                },
              },
            ];
      if (question.startsWith("Move") && first) {
        const answer = events.find((e) => e.kind === "answer") as
          | { answer: LibraryAnswer }
          | undefined;
        if (answer)
          answer.answer = {
            ...(answer.answer as LibraryAnswer),
            content: "I proposed moving it to Robotics.",
            citations: [],
            papers: 0,
            proposal: {
              changes: [
                {
                  paper_id: first.id,
                  title: first.title,
                  action: "move_to_folder",
                  value: "Robotics",
                },
              ],
            },
          };
      }
      if (question.startsWith("Find") && first) {
        const answer = events.find((e) => e.kind === "answer") as
          | { answer: LibraryAnswer }
          | undefined;
        if (answer)
          answer.answer = {
            ...(answer.answer as LibraryAnswer),
            content: "Two papers look worth reading; you already have one.",
            citations: [],
            papers: 0,
            suggestions: [
              {
                title: "Radix sorting at scale",
                authors: ["Bo Li", "Cy Ng", "Di Wu"],
                year: 2025,
                abstract: "We sort a billion keys on one GPU.",
                arxiv_id: "2501.00001",
                url: "https://arxiv.org/abs/2501.00001",
                cited_by: 1200,
                source: "OpenAlex",
                why: "It pushes the same sorting idea to GPUs.",
              },
              {
                title: first.title,
                year: 2012,
                source: "arXiv",
                why: "The paper this question started from.",
                paper_id: first.id,
              },
            ],
          };
      }
      const saved = events.find((e) => e.kind === "answer");
      if (saved && "answer" in saved) {
        api.libraryAnswers.push(saved.answer as LibraryAnswer);
        const at = new Date(Date.UTC(2026, 0, 1, 0, api.libraryAnswers.length)).toISOString();
        const was = api.libraryThreads.find((t) => t.id === threadId);
        api.libraryThreads = [
          was
            ? { ...was, updated_at: at }
            : { id: threadId, title: question, created_at: at, updated_at: at },
          ...api.libraryThreads.filter((t) => t.id !== threadId),
        ];
      }
      return route.fulfill({
        contentType: "text/event-stream",
        body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
      });
    }
    const refile = pathname.match(/^\/library\/answers\/([^/]+)\/(apply|undo)$/);
    if (refile && method === "POST") {
      const at = api.libraryAnswers.findIndex((x) => x.id === refile[1]);
      const answer = api.libraryAnswers[at];
      if (!answer?.proposal) return route.fulfill({ status: 404 });
      const before: Record<string, { collections: string[]; tags: string[] }> = {};
      for (const c of answer.proposal.changes) {
        const p = api.papers.find((x) => x.id === c.paper_id);
        if (!p) continue;
        if (refile[2] === "apply") {
          before[p.id] = { collections: p.collections ?? [], tags: p.tags ?? [] };
          p.collections = [c.value];
        } else p.collections = answer.proposal.before?.[p.id]?.collections ?? [];
      }
      const state = refile[2] === "apply" ? ("applied" as const) : ("undone" as const);
      const next = { ...answer, proposal: { ...answer.proposal, state, before } };
      api.libraryAnswers[at] = next;
      return json(next);
    }
    if (pathname === "/library/threads") return json(api.libraryThreads);
    const thread = pathname.match(/^\/library\/threads\/([^/]+)$/)?.[1];
    if (thread) {
      if (method === "DELETE") {
        api.libraryThreads = api.libraryThreads.filter((t) => t.id !== thread);
        api.libraryAnswers = api.libraryAnswers.filter((a) => a.thread_id !== thread);
        return route.fulfill({ status: 204 });
      }
      if (method === "PATCH") {
        const title: string = req.postDataJSON().title;
        api.libraryThreads = api.libraryThreads.map((t) => (t.id === thread ? { ...t, title } : t));
      }
      return json(
        method === "PATCH"
          ? api.libraryThreads.find((t) => t.id === thread)
          : api.libraryAnswers.filter((a) => a.thread_id === thread),
      );
    }
    if (pathname.startsWith("/library/answers/") && method === "DELETE") {
      const id = pathname.split("/").at(-1);
      api.libraryAnswers = api.libraryAnswers.filter((a) => a.id !== id);
      return route.fulfill({ status: 204 });
    }
    if (pathname === "/papers/build") {
      const ids: string[] = req.postDataJSON().ids;
      const queued = api.papers.filter((x) => ids.includes(x.id));
      for (const q of queued) Object.assign(q, busy);
      return json(queued);
    }
    if (pathname === "/papers" || pathname === "/papers/arxiv") {
      const url: string = pathname === "/papers" ? "" : req.postDataJSON().url;
      if (url && !/\d{4}\.\d{4,5}/.test(url)) return json({ detail: "not an arXiv id" }, 422);
      const taken = api.papers.filter((x) => x.id.startsWith("new")).length;
      const made = paper({
        id: taken ? `new-${taken + 1}` : "new",
        title: "New paper",
        graph_version: null,
        has_document: false,
        status: "parsing",
        job_id: "j",
        progress: { stage: "parsing", percent: 12, message: "Finding sentences" },
      });
      api.papers.unshift(made);
      return json({ paper: made, job_id: "j" }, 201);
    }

    const [, , id, what, sub] = pathname.split("/");
    const p = api.papers.find((x) => x.id === id);
    if (!p) return json({ detail: "That paper isn't in your library" }, 404);
    switch (what) {
      case undefined:
        if (method === "DELETE") {
          toTrash([p.id]);
          return route.fulfill({ status: 204 });
        }
        if (method === "PATCH") Object.assign(p, req.postDataJSON());
        return json(p);
      case "reading": {
        api.reading[p.id] ??= {};
        const pages = api.reading[p.id] ?? {};
        if (method === "POST") {
          for (const [n, s] of Object.entries(req.postDataJSON().pages as Record<string, number>))
            pages[n] = (pages[n] ?? 0) + s;
          return route.fulfill({ status: 204 });
        }
        return json({ today: Object.values(pages).reduce((a, b) => a + b, 0), pages });
      }
      case "pdf":
        return route.fulfill({ contentType: "application/pdf", body: pdf() });
      case "document":
        return json(doc);
      case "graph": {
        const g = graph(Number(searchParams.get("version")));
        if (api.draft) {
          g.provenance = { ...g.provenance, draft: true };
          const root = g.nodes.find((n) => n.id === g.root_id);
          if (root) root.label = `Draft ${root.label}`;
        }
        return json(g);
      }
      case "terms":
        if (method === "POST") api.glossary = glossary;
        return json(api.glossary);
      case "extract":
      case "retry":
        Object.assign(p, busy);
        return json({ paper: p, job_id: "j" });
      case "cancel":
        Object.assign(
          p,
          p.has_document
            ? { job_id: null, progress: null, status: "ready", error: null }
            : { job_id: null, progress: null, status: "failed", error: "Stopped" },
        );
        return json(p);
      case "chats": {
        const cid = sub;
        const action = pathname.split("/")[5];
        if (!cid)
          return json(api.chats.map((t) => ({ ...t, writing: api.writing?.chat === t.id })));
        const thread = api.chats.find((t) => t.id === cid);
        if (!thread) return json({ detail: "No such conversation" }, 404);
        if (action === "messages" && method === "DELETE") {
          const from = api.chat.findIndex((m) => m.id === pathname.split("/")[6]);
          if (from < 0) return json({ detail: "No such message" }, 404);
          const kept = api.chat.slice(0, from);
          api.chat = [...kept, ...api.chat.slice(from).filter((m) => m.chat_id !== cid)];
          return route.fulfill({ status: 204 });
        }
        if (method === "DELETE") {
          api.chats = api.chats.filter((t) => t.id !== cid);
          api.chat = api.chat.filter((m) => m.chat_id !== cid);
          return route.fulfill({ status: 204 });
        }
        if (method === "PATCH") {
          thread.title = req.postDataJSON().title;
          return json({ ...thread, writing: false });
        }
        if (action === "stop") return route.fulfill({ status: 204 });
        if (action === "answer") {
          const w = api.writing;
          if (!w || w.chat !== cid)
            return route.fulfill({ contentType: "text/event-stream", body: "" });
          const answer = api.chat.find((m) => m.chat_id === cid && m.status === "writing");
          if (!answer) throw new Error("writing without an answer row");
          const events: unknown[] = [
            { kind: "writing", message: { ...answer, content: w.text } },
            { kind: "text", text: w.rest },
          ];
          Object.assign(answer, { content: w.text + w.rest, status: "done", model: "local:small" });
          events.push({ kind: "answer", message: answer });
          api.writing = null;
          return route.fulfill({
            contentType: "text/event-stream",
            body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
          });
        }
        return json(api.chat.filter((m) => m.chat_id === cid));
      }
      case "chat": {
        if (sub === "suggestions") return json({ questions: api.suggestions });
        const body = req.postDataJSON();
        if (body.chat_id && !api.chats.some((t) => t.id === body.chat_id))
          return json({ detail: "No such conversation" }, 404);
        api.asked.push(body);
        const at = "2026-01-01T00:00:00Z";
        let chatId: string = body.chat_id;
        if (!chatId) {
          chatId = `c${api.chats.length + 1}`;
          api.chats.unshift({
            id: chatId,
            paper_id: p.id,
            title: body.question,
            created_at: at,
            updated_at: at,
          });
        }
        const question: ChatMessage = {
          id: `m${api.chat.length}`,
          paper_id: p.id,
          chat_id: chatId,
          role: "user",
          content: body.question,
          context: body.context,
          citations: [],
          created_at: at,
        };
        const events: unknown[] = [{ kind: "question", message: question }];
        if (typeof api.reply !== "string") {
          events.push({ kind: "error", text: api.reply.error });
          if (!body.chat_id) api.chats = api.chats.filter((t) => t.id !== chatId);
        } else {
          const made = /^quiz me/i.test(body.question) ? api.toMake : [];
          const text = made.length ? "Here are questions for you." : api.reply;
          api.cards.push(...made);
          if (made.length) events.push({ kind: "cards" });
          if (api.thinking) events.push({ kind: "thinking", text: api.thinking });
          for (let i = 0; i < text.length; i += 6)
            events.push({ kind: "text", text: text.slice(i, i + 6) });
          const cited = text.includes("[s0007]")
            ? [
                {
                  sentence_id: "s0007",
                  quote: "Sorting is quick.",
                  page: 2,
                  bboxes: [lineBox(0, 2)],
                },
              ]
            : [];
          const figures = text.includes("[fig_0]")
            ? [
                {
                  id: "fig_0",
                  label: "Figure 1",
                  kind: "figure" as const,
                  caption: "Time against input size.",
                  page: 2,
                  bboxes: [lineBox(0, 2)],
                },
              ]
            : [];
          const reply: ChatMessage = {
            id: `m${api.chat.length + 1}`,
            paper_id: p.id,
            chat_id: chatId,
            role: "assistant",
            content: text,
            citations: cited,
            figures,
            cards: made.map((c) => c.id),
            study: made.length ? null : api.study,
            model: "local:small",
            thinking: api.thinking || null,
            created_at: at,
          };
          api.chat.push(question, reply);
          events.push({ kind: "answer", message: reply });
        }
        return route.fulfill({
          contentType: "text/event-stream",
          body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
        });
      }
      case "lens": {
        const kind = sub as Lens["kind"];
        if (method === "POST") {
          api.lensMade += 1;
          api.lenses[kind] = {
            kind,
            version: Number(new URL(req.url()).searchParams.get("version")),
            model: "local:small",
            topics: [
              {
                node_id: "m1",
                label:
                  kind === "newcomer"
                    ? "How it works, in plain words"
                    : "Transformer: stacked self-attention",
                summary: "Simply put.",
              },
            ],
          };
        }
        return json(api.lenses[kind] ?? null);
      }
      case "edits": {
        const node = sub ? decodeURIComponent(sub) : null;
        if (method === "PUT" && node) {
          const made = { ...req.postDataJSON(), paper_id: p.id, node_id: node, updated_at: "" };
          api.edits = [...api.edits.filter((e) => e.node_id !== node), made];
          return json(made);
        }
        if (method === "DELETE" && node) {
          api.edits = api.edits.filter((e) => e.node_id !== node);
          return route.fulfill({ status: 204 });
        }
        return json(api.edits);
      }
      case "notebook": {
        if (sub === "pictures") {
          if (method === "POST") {
            api.pictures += 1;
            return json(
              {
                src: `/papers/${p.id}/notebook/pictures/${String(api.pictures).padStart(16, "0")}.png`,
              },
              201,
            );
          }
          return route.fulfill({ contentType: "image/png", body: Buffer.from(DOT_PNG, "base64") });
        }
        const old = api.notebooks[p.id];
        if (method === "PUT") {
          const body = req.postDataJSON();
          if ((old?.version ?? 0) !== body.version)
            return json(
              { detail: "You changed these notes in another window. Here is that version." },
              409,
            );
          const saved: Note = {
            id: old?.id ?? `nb-${p.id}`,
            paper_id: p.id,
            title: body.title ?? "",
            doc: body.doc,
            text: body.text ?? "",
            version: body.version + 1,
            created_at: "",
            updated_at: "",
          };
          api.notebooks[p.id] = saved;
          return json(saved);
        }
        return json(old ?? null);
      }
      case "annotations": {
        const at = api.notes.findIndex((n) => n.id === sub);
        const old = api.notes[at];
        if (method === "POST") {
          const made = {
            id: `n${api.notes.length}`,
            paper_id: p.id,
            comment: "",
            created_at: "",
            updated_at: "",
            ...req.postDataJSON(),
          };
          api.notes.push(made);
          return json(made, 201);
        }
        if (method === "PATCH" && old) {
          Object.assign(old, req.postDataJSON());
          return json(old);
        }
        if (method === "DELETE") {
          api.notes.splice(at, 1);
          return route.fulfill({ status: 204 });
        }
        return json(api.notes);
      }
    }
    return json({ detail: "Not found" }, 404);
  };
  await page.route("http://localhost:8000/**", answer);
  return api;
}

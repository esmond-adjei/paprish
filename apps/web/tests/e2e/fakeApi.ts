import { readFileSync } from "node:fs";
import type { Page, Route } from "@playwright/test";
import type { DocModel } from "@/types/docmodel";
import type {
  Annotation,
  AppStatus,
  Glossary,
  PaperRecord,
  ZoteroImport,
  ZoteroStatus,
} from "@/types/library";
import type { PaperGraph } from "@/types/papergraph";

const LINE = "We present a faster sorting method today.";
const CITING = "Sorting was studied before [1] at length.";
// 12 pt text on a 14 pt grid from y 700, matching the PDF below.
const lineBox = (line: number, page = 1) => ({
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

export interface FakeApi {
  papers: PaperRecord[];
  notes: Annotation[];
  glossary: Glossary | null;
  status: AppStatus;
  zotero: ZoteroStatus;
  imports: ZoteroImport[];
  /** Makes every call fail as if the server had stopped. */
  down: boolean;
  calls: string[];
}

/** Answers every API call from memory, so browser tests never touch the real library or a model. */
export async function fakeApi(page: Page, papers: PaperRecord[]): Promise<FakeApi> {
  const choice = (name: string) => ({ ref: `local:${name}`, name, provider: "local", local: true });
  const api: FakeApi = {
    papers,
    notes: [],
    glossary: null,
    status: {
      database: true,
      parser: false,
      model: "local:small",
      model_ready: true,
      choices: [choice("small"), choice("large")],
      auto_map: false,
    },
    zotero: {
      found: true,
      path: "/home/me/Zotero",
      collections: [
        { key: "C1", name: "Networks", items: 65, with_pdf: 8 },
        { key: "C2", name: "CSPs", items: 5, with_pdf: 4 },
      ],
      with_pdf: 12,
      without_pdf: 59,
      imported: 0,
    },
    imports: [],
    down: false,
    calls: [],
  };
  const busy: Partial<PaperRecord> = {
    status: "extracting",
    job_id: "j",
    error: null,
    progress: { stage: "extracting", percent: 40, message: "Read 2 of 5 parts" },
  };

  const answer = async (route: Route) => {
    const req = route.request();
    const { pathname, searchParams } = new URL(req.url());
    const method = req.method();
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    if (api.down) return route.abort();
    if (method !== "GET") api.calls.push(`${method} ${pathname}`);

    if (pathname === "/status") return json(api.status);
    if (pathname === "/settings/model") {
      api.status.model = req.postDataJSON().model;
      return json(api.status);
    }
    if (pathname === "/settings/auto-map") {
      api.status.auto_map = req.postDataJSON().auto_map;
      return json(api.status);
    }
    if (pathname === "/zotero") return json(api.zotero);
    if (pathname === "/zotero/import") {
      const body: ZoteroImport = req.postDataJSON();
      api.imports.push(body);
      api.zotero.imported = 4;
      api.papers.push(
        paper({ id: "z1", title: "From Zotero", source: "zotero", collections: ["CSPs"] }),
      );
      return json({ added: 4, skipped: 0, without_pdf: 1, annotations: 2, failed: [] });
    }
    if (pathname === "/papers" && method === "GET") return json(api.papers);
    if (pathname === "/papers/build") {
      const ids: string[] = req.postDataJSON().ids;
      const queued = api.papers.filter((x) => ids.includes(x.id));
      for (const q of queued) Object.assign(q, busy);
      return json(queued);
    }
    if (pathname === "/papers" || pathname === "/papers/arxiv") {
      const url: string = pathname === "/papers" ? "" : req.postDataJSON().url;
      if (url && !/\d{4}\.\d{4,5}/.test(url)) return json({ detail: "not an arXiv id" }, 422);
      const made = paper({
        id: "new",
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
    if (!p) return json({ detail: "No such paper" }, 404);
    switch (what) {
      case undefined:
        if (method === "DELETE") {
          api.papers = api.papers.filter((x) => x !== p);
          return route.fulfill({ status: 204 });
        }
        if (method === "PATCH") Object.assign(p, req.postDataJSON());
        return json(p);
      case "pdf":
        return route.fulfill({ contentType: "application/pdf", body: pdf() });
      case "document":
        return json(doc);
      case "graph":
        return json(graph(Number(searchParams.get("version"))));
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

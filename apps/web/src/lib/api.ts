import type { DocModel } from "@/types/docmodel";
import type {
  Annotation,
  AnnotationIn,
  AnnotationPatch,
  AppStatus,
  Glossary,
  MapVersion,
  PaperCreated,
  PaperRecord,
  ZoteroImport,
  ZoteroImportResult,
  ZoteroStatus,
} from "@/types/library";
import type { PaperGraph } from "@/types/papergraph";

export const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export class ApiError extends Error {
  /** 0 when the server could not be reached at all. */
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API + path, { cache: "no-store", ...init });
  } catch {
    throw new ApiError(0, "Paprish cannot reach its server.");
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { detail?: unknown } | null;
    const detail = typeof body?.detail === "string" ? body.detail : "That did not work. Try again.";
    throw new ApiError(res.status, detail);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

const paper = (id: string) => `/papers/${encodeURIComponent(id)}`;

export const api = {
  papers: () => call<PaperRecord[]>("/papers"),
  paper: (id: string) => call<PaperRecord>(paper(id)),
  addArxiv: (url: string) => call<PaperCreated>("/papers/arxiv", json("POST", { url })),
  upload: (file: File) => {
    const body = new FormData();
    body.append("file", file);
    return call<PaperCreated>("/papers", { method: "POST", body });
  },
  rename: (id: string, title: string) => call<PaperRecord>(paper(id), json("PATCH", { title })),
  remove: (id: string) => call<void>(paper(id), { method: "DELETE" }),
  retry: (id: string) => call<PaperCreated>(`${paper(id)}/retry`, { method: "POST" }),
  buildMap: (id: string) => call<PaperCreated>(`${paper(id)}/extract`, { method: "POST" }),
  buildMaps: (ids: string[]) => call<PaperRecord[]>("/papers/build", json("POST", { ids })),
  cancel: (id: string) => call<PaperRecord>(`${paper(id)}/cancel`, { method: "POST" }),
  pdfUrl: (id: string) => `${API}${paper(id)}/pdf`,
  document: (id: string) => call<DocModel>(`${paper(id)}/document`),
  terms: (id: string) => call<Glossary | null>(`${paper(id)}/terms`),
  findTerms: (id: string) => call<Glossary>(`${paper(id)}/terms`, { method: "POST" }),
  graph: (id: string, version: number) => call<PaperGraph>(`${paper(id)}/graph?version=${version}`),
  versions: (id: string) => call<MapVersion[]>(`${paper(id)}/versions`),
  annotations: (id: string) => call<Annotation[]>(`${paper(id)}/annotations`),
  annotate: (id: string, a: AnnotationIn) =>
    call<Annotation>(`${paper(id)}/annotations`, json("POST", a)),
  editAnnotation: (id: string, ann: string, patch: AnnotationPatch) =>
    call<Annotation>(`${paper(id)}/annotations/${ann}`, json("PATCH", patch)),
  removeAnnotation: (id: string, ann: string) =>
    call<void>(`${paper(id)}/annotations/${ann}`, { method: "DELETE" }),
  status: () => call<AppStatus>("/status"),
  setModel: (model: string) => call<AppStatus>("/settings/model", json("PUT", { model })),
  setAutoMap: (on: boolean) => call<AppStatus>("/settings/auto-map", json("PUT", { auto_map: on })),
  zotero: () => call<ZoteroStatus>("/zotero"),
  importZotero: (body: ZoteroImport) =>
    call<ZoteroImportResult>("/zotero/import", json("POST", body)),
};

export const isBusy = (p: PaperRecord) => p.status !== "ready" && p.status !== "failed";

/** A readable paper whose map the user has not asked for yet. */
export const needsMap = (p: PaperRecord) =>
  p.status === "ready" && !p.graph_version && p.has_document && p.source !== "sample";

/** Plain words for an error, saying what happens next when the app is already retrying. */
export function explain(e: unknown): string {
  if (e instanceof ApiError && e.status === 0)
    return "Paprish cannot reach its server. Trying again.";
  if (e instanceof ApiError && e.status === 503)
    return "The library database is not running yet. Trying again.";
  return e instanceof Error ? e.message : "Something went wrong.";
}

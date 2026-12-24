import type { DocModel } from "@/types/docmodel";
import type {
  AgentFound,
  AgentIn,
  AgentModels,
  AgentsOut,
  Annotation,
  AnnotationIn,
  AnnotationPatch,
  AppStatus,
  Card,
  CardAnswer,
  CardEdit,
  CardIn,
  ChatAsk,
  ChatEvent,
  ChatMessage,
  ChatSuggestions,
  ChatThread,
  ConnectionIn,
  DailyCards,
  Deck,
  Defence,
  DuplicateGroup,
  Glossary,
  Judgement,
  Lens,
  LibraryAnswer,
  LibraryEvent,
  LibraryThread,
  MapEdit,
  MapEditIn,
  Note,
  NoteHit,
  NotePicture,
  NoteSave,
  PaperCreated,
  PaperReading,
  PaperRecord,
  ProviderModels,
  ProviderProbe,
  ProvidersOut,
  ReadingBeat,
  ReadingDay,
  SpeechPart,
  ZoteroImport,
  ZoteroImportResult,
  ZoteroStatus,
} from "@/types/library";
import type { PaperGraph } from "@/types/papergraph";

/** A newer desktop version; `ready` when it has downloaded and a restart installs it. */
export interface DesktopUpdate {
  version: string;
  ready: boolean;
}

declare global {
  interface Window {
    /** Set by the desktop app's preload script. */
    paprish?: {
      api: string;
      desktop: true;
      platform: string;
      titleBar: (color: string, symbolColor: string) => void;
      version?: string;
      chooseFolder: (start?: string) => Promise<string | null>;
      /** Returns a function that stops listening. */
      onUpdate: (done: (update: DesktopUpdate) => void) => () => void;
      applyUpdate: () => void;
    };
  }
}

export const API =
  (typeof window === "undefined" ? undefined : window.paprish?.api) ??
  process.env.NEXT_PUBLIC_API_URL ??
  "http://localhost:8000";

export class ApiError extends Error {
  /** 0 when the server could not be reached at all. */
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function send(path: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(API + path, { cache: "no-store", ...init });
  } catch (e) {
    if (init.signal?.aborted) throw e;
    throw new ApiError(0, "Can't reach Paprish on your computer.");
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { detail?: unknown } | null;
    const detail = typeof body?.detail === "string" ? body.detail : "That didn't work. Try again.";
    throw new ApiError(res.status, detail);
  }
  return res;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await send(path, init);
  // An answer already on its way may predate this change, so the next caller asks anew.
  if (init.method) for (const seen of polled.values()) seen.flight = undefined;
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const polled = new Map<string, { text?: string; data?: unknown; flight?: Promise<unknown> }>();

/** For what is polled: callers at once share one request, and an unchanged answer keeps its object, so nothing re-renders. Never mutate the result. */
function fresh<T>(path: string): Promise<T> {
  const seen = polled.get(path) ?? {};
  polled.set(path, seen);
  if (seen.flight) return seen.flight as Promise<T>;
  const flight: Promise<unknown> = send(path)
    .then((res) => res.text())
    .then((text) => {
      if (seen.flight !== flight) return JSON.parse(text);
      if (text !== seen.text) Object.assign(seen, { text, data: JSON.parse(text) });
      return seen.data;
    })
    .finally(() => {
      if (seen.flight === flight) seen.flight = undefined;
    });
  seen.flight = flight;
  return flight as Promise<T>;
}

/** Feeds each server-sent `data:` record to onEvent; returns leftover text that has no blank line after it yet. */
export function parseEvents<T>(text: string, onEvent: (e: T) => void): string {
  const records = text.split(/\r?\n\r?\n/);
  const rest = records.pop() ?? "";
  for (const record of records) {
    const data = record
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trimStart())
      .join("\n");
    if (data) onEvent(JSON.parse(data) as T);
  }
  return rest;
}

async function stream<T>(path: string, init: RequestInit, onEvent: (e: T) => void): Promise<void> {
  const { body, status } = await send(path, init);
  if (!body) throw new ApiError(status, "That didn't work. Try again.");
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer = parseEvents(buffer + value, onEvent);
  }
  parseEvents(`${buffer}\n\n`, onEvent);
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

const paper = (id: string) => `/papers/${encodeURIComponent(id)}`;

export const api = {
  papers: () => fresh<PaperRecord[]>("/papers"),
  paper: (id: string) => fresh<PaperRecord>(paper(id)),
  addArxiv: (url: string) => call<PaperCreated>("/papers/arxiv", json("POST", { url })),
  upload: (file: File) => {
    const body = new FormData();
    body.append("file", file);
    return call<PaperCreated>("/papers", { method: "POST", body });
  },
  rename: (id: string, title: string) => call<PaperRecord>(paper(id), json("PATCH", { title })),
  move: (id: string, collections: string[]) =>
    call<PaperRecord>(paper(id), json("PATCH", { collections })),
  folders: () => call<string[]>("/folders"),
  addFolder: (path: string) => call<string[]>("/folders", json("POST", { path })),
  renameFolder: (path: string, to: string) =>
    call<string[]>("/folders", json("PATCH", { path, to })),
  deleteFolder: (path: string) =>
    call<string[]>(`/folders?${new URLSearchParams({ path })}`, { method: "DELETE" }),
  /** Moves the paper to the trash. */
  remove: (id: string) => call<void>(paper(id), { method: "DELETE", keepalive: true }),
  trash: () => call<PaperRecord[]>("/trash"),
  restore: (id: string) =>
    call<PaperRecord>(`/trash/${encodeURIComponent(id)}/restore`, { method: "POST" }),
  purge: (id: string) => call<void>(`/trash/${encodeURIComponent(id)}`, { method: "DELETE" }),
  emptyTrash: () => call<void>("/trash", { method: "DELETE" }),
  trashedThumbnailUrl: (id: string) => `${API}/trash/${encodeURIComponent(id)}/thumbnail`,
  duplicates: () => call<DuplicateGroup[]>("/duplicates"),
  mergeDuplicates: (merge: { keep: string; others: string[] }) =>
    call<PaperRecord>("/duplicates/merge", json("POST", merge)),
  setApart: (told: { papers: string[]; apart: boolean }) =>
    call<void>("/duplicates/apart", json("POST", told)),
  retry: (id: string) => call<PaperCreated>(`${paper(id)}/retry`, { method: "POST" }),
  buildMap: (id: string) => call<PaperCreated>(`${paper(id)}/extract`, { method: "POST" }),
  buildMaps: (ids: string[]) => call<PaperRecord[]>("/papers/build", json("POST", { ids })),
  cancel: (id: string) => call<PaperRecord>(`${paper(id)}/cancel`, { method: "POST" }),
  pdfUrl: (id: string) => `${API}${paper(id)}/pdf`,
  thumbnailUrl: (id: string) => `${API}${paper(id)}/thumbnail`,
  pageUrl: (id: string, page: number) => `${API}${paper(id)}/pages/${page}`,
  document: (id: string) => call<DocModel>(`${paper(id)}/document`),
  terms: (id: string) => call<Glossary | null>(`${paper(id)}/terms`),
  findTerms: (id: string) => call<Glossary>(`${paper(id)}/terms`, { method: "POST" }),
  graph: (id: string, version: number) => call<PaperGraph>(`${paper(id)}/graph?version=${version}`),
  lens: (id: string, kind: Lens["kind"], version: number) =>
    call<Lens | null>(`${paper(id)}/lens/${kind}?version=${version}`),
  makeLens: (id: string, kind: Lens["kind"], version: number) =>
    call<Lens>(`${paper(id)}/lens/${kind}?version=${version}`, { method: "POST" }),
  edits: (id: string) => call<MapEdit[]>(`${paper(id)}/edits`),
  putEdit: (id: string, node: string, e: MapEditIn) =>
    call<MapEdit>(`${paper(id)}/edits/${encodeURIComponent(node)}`, json("PUT", e)),
  removeEdit: (id: string, node: string) =>
    call<void>(`${paper(id)}/edits/${encodeURIComponent(node)}`, { method: "DELETE" }),
  reading: (id: string, today: string) => call<PaperReading>(`${paper(id)}/reading?today=${today}`),
  /** keepalive lets the last seconds still go out while the page is closing. */
  addReading: (id: string, beat: ReadingBeat) =>
    call<void>(`${paper(id)}/reading`, { ...json("POST", beat), keepalive: true }),
  readingDays: (since: string) => call<ReadingDay[]>(`/reading/days?since=${since}`),
  annotations: (id: string) => call<Annotation[]>(`${paper(id)}/annotations`),
  annotate: (id: string, a: AnnotationIn) =>
    call<Annotation>(`${paper(id)}/annotations`, json("POST", a)),
  editAnnotation: (id: string, ann: string, patch: AnnotationPatch) =>
    call<Annotation>(`${paper(id)}/annotations/${ann}`, {
      ...json("PATCH", patch),
      // Lets a comment typed just before the window closes arrive; browsers refuse it over 64 KB.
      keepalive: (patch.comment?.length ?? 0) < 15_000,
    }),
  removeAnnotation: (id: string, ann: string) =>
    call<void>(`${paper(id)}/annotations/${ann}`, { method: "DELETE" }),
  notebook: (id: string) => call<Note | null>(`${paper(id)}/notebook`),
  notebooks: () => call<Note[]>("/notes"),
  allAnnotations: () => call<Annotation[]>("/annotations"),
  addNotePicture: (id: string, picture: Blob) => {
    const form = new FormData();
    form.append("file", picture, "picture");
    return call<NotePicture>(`${paper(id)}/notebook/pictures`, { method: "POST", body: form });
  },
  cards: (id: string, today: string) => call<Deck>(`${paper(id)}/cards?today=${today}`),
  writeCards: (id: string, today: string) =>
    call<Deck>(`${paper(id)}/cards/write?today=${today}`, { method: "POST" }),
  addCard: (id: string, card: CardIn) => call<Card>(`${paper(id)}/cards`, json("POST", card)),
  editCard: (card: string, edit: CardEdit) => call<Card>(`/cards/${card}`, json("PATCH", edit)),
  restoreCard: (card: string) => call<Card>(`/cards/${card}/restore`, { method: "POST" }),
  removeCard: (card: string) => call<void>(`/cards/${card}`, { method: "DELETE" }),
  answerCard: (card: string, answer: CardAnswer) =>
    call<Card>(`/cards/${card}/answers`, json("POST", answer)),
  defend: (card: string, text: string) =>
    call<Defence>(`/cards/${card}/defence`, json("POST", { text })),
  dailyCards: (today: string) => call<DailyCards>(`/cards/daily?today=${today}`),
  judgement: () => call<Judgement[]>("/cards/judgement"),
  figureUrl: (id: string, figure: string) =>
    `${API}${paper(id)}/figures/${encodeURIComponent(figure)}`,
  searchNotes: (q: string) => call<NoteHit[]>(`/notes/search?q=${encodeURIComponent(q)}`),
  saveNotebook: (id: string, note: NoteSave, leaving = false) =>
    call<Note>(`${paper(id)}/notebook`, { ...json("PUT", note), keepalive: leaving }),
  status: () => call<AppStatus>("/status"),
  setModel: (model: string) => call<AppStatus>("/settings/model", json("PUT", { model })),
  setAutoMap: (on: boolean) => call<AppStatus>("/settings/auto-map", json("PUT", { auto_map: on })),
  setChatModel: (model: string | null) =>
    call<AppStatus>("/settings/chat-model", json("PUT", { model })),
  agents: () => call<AgentsOut>("/settings/agents"),
  agentModels: (id: string, fresh = false) =>
    call<AgentModels>(
      `/settings/agents/${encodeURIComponent(id)}/models${fresh ? "?fresh=true" : ""}`,
    ),
  seenAgentModels: (id: string) =>
    call<void>(`/settings/agents/${encodeURIComponent(id)}/models/seen`, { method: "POST" }),
  checkAgent: (command: string) =>
    call<AgentFound>("/settings/agents/check", json("POST", { command })),
  saveAgent: (id: string | null, body: AgentIn) =>
    call<AgentsOut>(
      id ? `/settings/agents/${encodeURIComponent(id)}` : "/settings/agents",
      json(id ? "PUT" : "POST", body),
    ),
  removeAgent: (id: string) =>
    call<void>(`/settings/agents/${encodeURIComponent(id)}`, { method: "DELETE" }),
  providers: () => call<ProvidersOut>("/settings/providers"),
  findModels: (probe: ProviderProbe) =>
    call<ProviderModels>("/settings/providers/models", json("POST", probe)),
  connect: (id: string | null, body: ConnectionIn) =>
    call<ProvidersOut>(
      id ? `/settings/providers/${encodeURIComponent(id)}` : "/settings/providers",
      json(id ? "PUT" : "POST", body),
    ),
  disconnect: (id: string) =>
    call<void>(`/settings/providers/${encodeURIComponent(id)}`, { method: "DELETE" }),
  speechParts: () => call<SpeechPart[]>("/speech/parts"),
  downloadSpeech: (id: SpeechPart["id"]) =>
    call<SpeechPart[]>(`/speech/parts/${id}`, { method: "POST" }),
  stopSpeech: (id: SpeechPart["id"]) =>
    call<SpeechPart[]>(`/speech/parts/${id}/stop`, { method: "POST" }),
  removeSpeech: (id: SpeechPart["id"]) =>
    call<SpeechPart[]>(`/speech/parts/${id}`, { method: "DELETE" }),
  chats: (id: string) => call<ChatThread[]>(`${paper(id)}/chats`),
  rewindChat: (id: string, chat: string, message: string) =>
    call<void>(`${paper(id)}/chats/${chat}/messages/${message}`, { method: "DELETE" }),
  suggestions: (id: string) => call<ChatSuggestions>(`${paper(id)}/chat/suggestions`),
  chat: (id: string, chat: string) => call<ChatMessage[]>(`${paper(id)}/chats/${chat}`),
  renameChat: (id: string, chat: string, title: string) =>
    call<ChatThread>(`${paper(id)}/chats/${chat}`, json("PATCH", { title })),
  deleteChat: (id: string, chat: string) =>
    call<void>(`${paper(id)}/chats/${chat}`, { method: "DELETE" }),
  stopAnswer: (id: string, chat: string) =>
    call<void>(`${paper(id)}/chats/${chat}/stop`, { method: "POST" }),
  /** Joins an answer still being written; ends at once when there is none. */
  followAnswer: (id: string, chat: string, onEvent: (e: ChatEvent) => void, signal?: AbortSignal) =>
    stream(`${paper(id)}/chats/${chat}/answer`, { signal }, onEvent),
  /** Leaving the stream does not stop the answer; stopAnswer does. */
  ask: (id: string, body: ChatAsk, onEvent: (e: ChatEvent) => void, signal?: AbortSignal) =>
    stream(`${paper(id)}/chat`, { ...json("POST", body), signal }, onEvent),
  libraryThreads: () => call<LibraryThread[]>("/library/threads"),
  libraryThread: (id: string) => call<LibraryAnswer[]>(`/library/threads/${id}`),
  renameLibraryThread: (id: string, title: string) =>
    call<LibraryThread>(`/library/threads/${id}`, json("PATCH", { title })),
  deleteLibraryThread: (id: string) => call<void>(`/library/threads/${id}`, { method: "DELETE" }),
  forgetLibraryAnswer: (id: string) => call<void>(`/library/answers/${id}`, { method: "DELETE" }),
  /** Continues the conversation named, or starts one; the saved answer says which. */
  askLibrary: (
    question: string,
    threadId: string | null,
    onEvent: (e: LibraryEvent) => void,
    signal?: AbortSignal,
    spoken = false,
  ) =>
    stream(
      "/library/ask",
      { ...json("POST", { question, spoken, thread_id: threadId }), signal },
      onEvent,
    ),
  applyProposal: (answerId: string) =>
    call<LibraryAnswer>(`/library/answers/${answerId}/apply`, { method: "POST" }),
  undoProposal: (answerId: string) =>
    call<LibraryAnswer>(`/library/answers/${answerId}/undo`, { method: "POST" }),
  zotero: () => call<ZoteroStatus>("/zotero"),
  setZoteroFolder: (path: string) => call<ZoteroStatus>("/zotero/folder", json("PUT", { path })),
  resetZoteroFolder: () => call<ZoteroStatus>("/zotero/folder", { method: "DELETE" }),
  zoteroWeb: () => call<ZoteroStatus>("/zotero/web"),
  connectZoteroWeb: (key: string) => call<ZoteroStatus>("/zotero/web", json("PUT", { key })),
  disconnectZoteroWeb: () => call<void>("/zotero/web", { method: "DELETE" }),
  importZotero: (body: ZoteroImport) =>
    call<ZoteroImportResult>("/zotero/import", json("POST", body)),
};

export const isBusy = (p: PaperRecord) => p.status !== "ready" && p.status !== "failed";

/** A readable paper whose map the user has not asked for yet. */
export const needsMap = (p: PaperRecord) =>
  p.status === "ready" && !p.graph_version && p.has_document && p.source !== "sample";

/** The server or its database is away for now, so the same request may work later. */
export const isAway = (e: unknown) => e instanceof ApiError && (e.status === 0 || e.status === 503);

/** Plain words for an error. */
export function explain(e: unknown): string {
  if (e instanceof ApiError && e.status === 503) return "Your library isn't running yet.";
  return e instanceof Error ? e.message : "Something went wrong.";
}

/** As `explain`, only where the app does ask again by itself. */
export const explainRetrying = (e: unknown) =>
  isAway(e) ? `${explain(e)} Trying again.` : explain(e);

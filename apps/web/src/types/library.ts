/* Generated from packages/schema by scripts/gen-types.ts. Do not edit; run `make gen`. */

/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "PaperStatus".
 */
export type PaperStatus = "fetching" | "parsing" | "extracting" | "verifying" | "ready" | "failed";
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "CardKind".
 */
export type CardKind =
  "redacted" | "result" | "figure" | "link" | "forgery" | "defend" | "term" | "versus" | "own";
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "NodeType".
 */
export type NodeType =
  | "gist"
  | "question"
  | "claim"
  | "method"
  | "result"
  | "limitation"
  | "definition"
  | "prior_work"
  | "figure";
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "EdgeType".
 */
export type EdgeType =
  | "contains"
  | "supports"
  | "contradicts"
  | "mitigates"
  | "builds_on"
  | "departs_from"
  | "compared_with"
  | "illustrates";
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "Sureness".
 */
export type Sureness = "guess" | "think" | "certain";

/**
 * Bundles the API records into one JSON Schema for TypeScript generation; never sent on the wire.
 */
export interface LibraryContract {
  paper: PaperRecord;
  created: PaperCreated;
  duplicate_group: DuplicateGroup;
  merge_request: MergeRequest;
  not_duplicates: NotDuplicates;
  event: JobEvent;
  arxiv: ArxivRequest;
  annotation: Annotation;
  annotation_in: AnnotationIn;
  annotation_patch: AnnotationPatch;
  note: Note;
  note_save: NoteSave;
  note_hit: NoteHit;
  note_picture: NotePicture;
  reading_beat: ReadingBeat;
  paper_reading: PaperReading;
  reading_day: ReadingDay;
  deck: Deck;
  card_in: CardIn;
  card_edit: CardEdit;
  card_answer: CardAnswer;
  daily_cards: DailyCards;
  defence: Defence;
  defence_in: DefenceIn;
  judgement: Judgement;
  map_edit: MapEdit;
  map_edit_in: MapEditIn;
  added_topic: AddedTopic;
  lens: Lens;
  paper_patch: PaperPatch;
  folder_in: FolderIn;
  folder_rename: FolderRename;
  glossary: Glossary;
  map_version: MapVersion;
  app_status: AppStatus;
  model_update: ModelUpdate;
  providers: ProvidersOut;
  chat_model_update: ChatModelUpdate;
  agents: AgentsOut;
  agent_in: AgentIn;
  agent_check: AgentCheck;
  agent_found: AgentFound;
  agent_models: AgentModels;
  provider_probe: ProviderProbe;
  provider_models: ProviderModels;
  connection_in: ConnectionIn;
  auto_map_update: AutoMapUpdate;
  zotero_status: ZoteroStatus;
  zotero_folder: ZoteroFolder;
  zotero_web_key: ZoteroWebKey;
  zotero_import: ZoteroImport;
  zotero_result: ZoteroImportResult;
  build: BuildRequest;
  chat_message: ChatMessage;
  chat_ask: ChatAsk;
  chat_event: ChatEvent;
  chat_thread: ChatThread;
  chat_rename: ChatRename;
  chat_suggestions: ChatSuggestions;
  library_ask: LibraryAsk;
  library_thread: LibraryThread;
  library_event: LibraryEvent;
  speech_part: SpeechPart;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "PaperRecord".
 */
export interface PaperRecord {
  id: string;
  title: string;
  authors?: string[];
  year?: number | null;
  venue?: string | null;
  arxiv_id?: string | null;
  doi?: string | null;
  abstract?: string | null;
  /**
   * Zotero's item type when imported, else guessed
   */
  kind?:
    | "journal-article"
    | "conference-paper"
    | "preprint"
    | "thesis"
    | "book"
    | "book-section"
    | "report"
    | "manuscript"
    | "web-page"
    | "document";
  source: "upload" | "arxiv" | "sample" | "zotero";
  tags?: string[];
  /**
   * Zotero collections, as 'Parent / Child'
   */
  collections?: string[];
  status: PaperStatus;
  error?: string | null;
  page_count?: number | null;
  has_pdf?: boolean;
  has_document?: boolean;
  /**
   * Newest stored graph, None until one exists
   */
  graph_version?: number | null;
  /**
   * The running job, if any
   */
  job_id?: string | null;
  progress?: JobEvent | null;
  created_at: string;
  updated_at: string;
  /**
   * When it went to the trash, if it is there
   */
  deleted_at?: string | null;
  /**
   * The copy that took over this one's notes and highlights
   */
  merged_into?: string | null;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "JobEvent".
 */
export interface JobEvent {
  stage: string;
  percent: number;
  message?: string;
  status?: "running" | "done" | "failed";
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "PaperCreated".
 */
export interface PaperCreated {
  paper: PaperRecord;
  /**
   * None when the paper was already in the library
   */
  job_id: string | null;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "DuplicateGroup".
 */
export interface DuplicateGroup {
  /**
   * The one best kept comes first
   *
   * @minItems 2
   */
  copies: [DuplicateCopy, DuplicateCopy, ...DuplicateCopy[]];
}
/**
 * One copy of a paper, with what the reader has made in it.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "DuplicateCopy".
 */
export interface DuplicateCopy {
  paper: PaperRecord;
  highlights?: number;
  chats?: number;
  has_notes?: boolean;
  read_seconds?: number;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "MergeRequest".
 */
export interface MergeRequest {
  keep: string;
  /**
   * @minItems 1
   * @maxItems 50
   */
  others: [string, ...string[]];
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "NotDuplicates".
 */
export interface NotDuplicates {
  /**
   * @minItems 2
   * @maxItems 51
   */
  papers: [string, string, ...string[]];
  /**
   * False takes the answer back
   */
  apart?: boolean;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ArxivRequest".
 */
export interface ArxivRequest {
  /**
   * An arXiv id or any arxiv.org link: abs, pdf or html
   */
  url: string;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "Annotation".
 */
export interface Annotation {
  kind?: "highlight" | "note";
  page: number;
  bboxes?: BBox[];
  /**
   * The highlighted text
   */
  quote?: string | null;
  color?: "yellow" | "red" | "green" | "blue" | "purple" | "orange" | "gray";
  comment?: string;
  /**
   * A map topic this note is attached to
   */
  node_id?: string | null;
  id: string;
  paper_id: string;
  created_at: string;
  updated_at: string;
}
/**
 * A rectangle on one PDF page, in PDF points, origin top left.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "BBox".
 */
export interface BBox {
  page: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "AnnotationIn".
 */
export interface AnnotationIn {
  kind?: "highlight" | "note";
  page: number;
  bboxes?: BBox[];
  /**
   * The highlighted text
   */
  quote?: string | null;
  color?: "yellow" | "red" | "green" | "blue" | "purple" | "orange" | "gray";
  comment?: string;
  /**
   * A map topic this note is attached to
   */
  node_id?: string | null;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "AnnotationPatch".
 */
export interface AnnotationPatch {
  color?: ("yellow" | "red" | "green" | "blue" | "purple" | "orange" | "gray") | null;
  comment?: string | null;
  node_id?: string | null;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "Note".
 */
export interface Note {
  id: string;
  /**
   * None for a note that belongs to no paper
   */
  paper_id: string | null;
  title: string;
  doc: {
    [k: string]: unknown;
  };
  text: string;
  version: number;
  created_at: string;
  updated_at: string;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "NoteSave".
 */
export interface NoteSave {
  /**
   * The version this save builds on; 0 makes a new note
   */
  version: number;
  title?: string;
  /**
   * The editor's document as ProseMirror JSON
   */
  doc: {
    [k: string]: unknown;
  };
  /**
   * Markdown made from doc, for search and export
   */
  text?: string;
}
/**
 * A passage of a notebook, or a highlight, found by a notes search.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "NoteHit".
 */
export interface NoteHit {
  paper_id: string;
  kind: "notebook" | "highlight";
  /**
   * The notebook's top-level block the passage is
   */
  block: number | null;
  annotation_id: string | null;
  text: string;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "NotePicture".
 */
export interface NotePicture {
  /**
   * Where the picture is served, relative to the API
   */
  src: string;
}
/**
 * Seconds spent on each page since the last beat, added to what is kept.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ReadingBeat".
 */
export interface ReadingBeat {
  /**
   * The reader's own calendar day, which the server cannot know
   */
  day: string;
  /**
   * Seconds by page number
   */
  pages: {
    [k: string]: number;
  };
}
/**
 * How long a paper has been read.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "PaperReading".
 */
export interface PaperReading {
  today: number;
  /**
   * Seconds by page number, over every day
   */
  pages: {
    [k: string]: number;
  };
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ReadingDay".
 */
export interface ReadingDay {
  day: string;
  seconds: number;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "Deck".
 */
export interface Deck {
  /**
   * In the order to ask them; those due come first
   */
  cards: Card[];
  /**
   * A model has written questions for this paper
   */
  written: boolean;
  /**
   * Those only the daily cards ask
   */
  daily?: Card[];
  archived?: Card[];
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "Card".
 */
export interface Card {
  kind: CardKind;
  prompt: string;
  answer: string;
  /**
   * Other typed answers that count
   */
  accept?: string[];
  /**
   * Empty when the answer is typed or recalled
   */
  choices?: string[];
  /**
   * The sentence the answer is inked out of
   */
  passage?: string | null;
  /**
   * May cite sentences, as in [s0040]
   */
  why?: string | null;
  /**
   * The sentences `why` cites
   */
  cites?: SourceSpan[];
  /**
   * Who wrote the cited works among the choices and topics, by name
   */
  bylines?: {
    [k: string]: string;
  };
  /**
   * What a good defence says
   */
  points?: string[];
  spans?: SourceSpan[];
  figure?: CardFigure | null;
  link?: CardLink | null;
  forgery?: CardForgery | null;
  /**
   * API path of a picture the reader cut out
   */
  picture?: string | null;
  id: string;
  paper: CardPaper;
  /**
   * Where it came from
   */
  by: "map" | "model" | "reader";
  /**
   * The papers to tell apart, for versus
   */
  rivals?: CardPaper[];
  /**
   * Null until first answered
   */
  memory?: CardMemory | null;
  pictures?: CardPicture[];
  /**
   * Kept in the list but not asked
   */
  archived?: boolean;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "SourceSpan".
 */
export interface SourceSpan {
  /**
   * Verbatim text from the parsed document, copied by code
   */
  quote: string;
  page: number;
  section?: string | null;
  /**
   * Ids from the parsed document, e.g. 's0142'
   */
  sentence_ids?: string[];
  /**
   * For highlighting in the PDF reader
   */
  bboxes?: BBox[];
  /**
   * e.g. 'Table 2', 'Equation 1'
   */
  figure_ref?: string | null;
  char_start?: number | null;
  char_end?: number | null;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "CardFigure".
 */
export interface CardFigure {
  id: string;
  label: string;
  page: number;
  caption?: string | null;
}
/**
 * Two topics and what joins them, one of them left for the reader to name.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "CardLink".
 */
export interface CardLink {
  source: CardEnd;
  target: CardEnd;
  relation: EdgeType;
  blank: "source" | "target";
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "CardEnd".
 */
export interface CardEnd {
  id: string;
  label: string;
  type: NodeType;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "CardForgery".
 */
export interface CardForgery {
  /**
   * Which of the choices was altered
   */
  choice: number;
  /**
   * The paper's own words
   */
  was: string;
  /**
   * What they were changed to
   */
  now: string;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "CardPaper".
 */
export interface CardPaper {
  id: string;
  title: string;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "CardMemory".
 */
export interface CardMemory {
  /**
   * How many steps apart its reviews have grown
   */
  box: number;
  due: string;
  last: string;
  sure: Sureness;
  correct: boolean;
}
/**
 * A figure or table that a card, or the sentence behind it, names.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "CardPicture".
 */
export interface CardPicture {
  figure: CardFigure;
  /**
   * Shown only once answered, as it may give the answer away
   */
  after: boolean;
}
/**
 * A card the reader makes.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "CardIn".
 */
export interface CardIn {
  prompt: string;
  answer?: string;
  spans?: SourceSpan[];
  picture?: string | null;
}
/**
 * What to change in a card; what is left out stays.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "CardEdit".
 */
export interface CardEdit {
  prompt?: string | null;
  answer?: string | null;
  accept?: string[] | null;
  /**
   * The answer among them
   */
  choices?: string[] | null;
  points?: string[] | null;
  why?: string | null;
  archived?: boolean | null;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "CardAnswer".
 */
export interface CardAnswer {
  /**
   * The reader's own calendar day
   */
  day: string;
  sure: Sureness;
  correct: boolean;
  daily?: boolean;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "DailyCards".
 */
export interface DailyCards {
  /**
   * Answered today
   */
  done: number;
  /**
   * Those left for today
   */
  cards: Card[];
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "Defence".
 */
export interface Defence {
  verdict: "strong" | "fair" | "weak";
  reply: string;
  /**
   * For each of the card's points, whether the defence made it
   */
  covered: boolean[];
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "DefenceIn".
 */
export interface DefenceIn {
  text: string;
}
/**
 * How often the reader was right at one level of sureness.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "Judgement".
 */
export interface Judgement {
  sure: Sureness;
  asked: number;
  right: number;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "MapEdit".
 */
export interface MapEdit {
  /**
   * A new name; null keeps the map's
   */
  label?: string | null;
  /**
   * A new rank; null keeps the map's
   */
  importance?: number | null;
  /**
   * Left off the map, with everything inside it
   */
  hidden?: boolean;
  note?: string;
  /**
   * The topic's type when edited, to find it again after a rebuild
   */
  anchor_type: string;
  /**
   * The topic's built name when edited
   */
  anchor_label: string;
  /**
   * The sentences the topic came from
   */
  anchor_sentences?: string[];
  /**
   * A new topic; the anchor then names where it hangs
   */
  added?: AddedTopic | null;
  paper_id: string;
  node_id: string;
  updated_at: string;
}
/**
 * A topic the reader put on the map, such as a chat answer.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "AddedTopic".
 */
export interface AddedTopic {
  label: string;
  summary?: string;
  spans?: SourceSpan[];
}
/**
 * The reader's change to one topic, kept apart from the built map so a rebuild never loses it.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "MapEditIn".
 */
export interface MapEditIn {
  /**
   * A new name; null keeps the map's
   */
  label?: string | null;
  /**
   * A new rank; null keeps the map's
   */
  importance?: number | null;
  /**
   * Left off the map, with everything inside it
   */
  hidden?: boolean;
  note?: string;
  /**
   * The topic's type when edited, to find it again after a rebuild
   */
  anchor_type: string;
  /**
   * The topic's built name when edited
   */
  anchor_label: string;
  /**
   * The sentences the topic came from
   */
  anchor_sentences?: string[];
  /**
   * A new topic; the anchor then names where it hangs
   */
  added?: AddedTopic | null;
}
/**
 * The map's topics reworded for one kind of reader; the built map is left as it was.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "Lens".
 */
export interface Lens {
  kind: "newcomer" | "expert";
  /**
   * The map version it rewords
   */
  version: number;
  topics: LensTopic[];
  model: string;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "LensTopic".
 */
export interface LensTopic {
  node_id: string;
  label: string;
  summary?: string | null;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "PaperPatch".
 */
export interface PaperPatch {
  title?: string | null;
  /**
   * Folder paths like 'Parent / Child'; replaces the paper's folders
   */
  collections?: string[] | null;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "FolderIn".
 */
export interface FolderIn {
  /**
   * Like 'Parent / Child'
   */
  path: string;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "FolderRename".
 */
export interface FolderRename {
  path: string;
  /**
   * The new full path, which may sit under another parent
   */
  to: string;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "Glossary".
 */
export interface Glossary {
  terms: Term[];
  model?: string | null;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "Term".
 */
export interface Term {
  /**
   * As the reader should see it, e.g. 'Scaled dot-product attention'
   */
  term: string;
  /**
   * Spellings that occur in the paper, abbreviations included
   *
   * @minItems 1
   */
  forms: [string, ...string[]];
  /**
   * Written by the model, not a quote
   */
  meaning: string;
  /**
   * The sentence that explains it best
   */
  sentence_id?: string | null;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "MapVersion".
 */
export interface MapVersion {
  version: number;
  model?: string | null;
  created_at: string;
}
/**
 * What the settings page shows: which services answer, and the model that builds maps.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "AppStatus".
 */
export interface AppStatus {
  database: boolean;
  /**
   * The PDF reader's model is downloaded
   */
  reader_ready?: boolean;
  /**
   * The chosen model is offered by a provider that answers
   */
  model_ready: boolean;
  model: string;
  choices: ModelChoice[];
  /**
   * Build the map as soon as a paper is added
   */
  auto_map?: boolean;
  /**
   * Answers questions; the map model when unset
   */
  chat_model?: string | null;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ModelChoice".
 */
export interface ModelChoice {
  /**
   * provider:model
   */
  ref: string;
  name: string;
  provider: string;
  /**
   * Runs on the user's own server, so it costs nothing per paper
   */
  local: boolean;
  /**
   * Tokens the model reads at once, when the provider says
   */
  context_window?: number | null;
  /**
   * An agent harness, which runs its own models on its own account
   */
  agent?: boolean;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ModelUpdate".
 */
export interface ModelUpdate {
  model: string;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ProvidersOut".
 */
export interface ProvidersOut {
  presets: ProviderPreset[];
  connections: ProviderConnection[];
}
/**
 * A provider Settings can connect: a hosted API or any OpenAI-compatible server.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ProviderPreset".
 */
export interface ProviderPreset {
  id: string;
  label: string;
  base_url?: string | null;
  needs_key: boolean;
  /**
   * Where the provider hands out API keys
   */
  keys_url?: string | null;
}
/**
 * A connected provider; the key itself never leaves the server.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ProviderConnection".
 */
export interface ProviderConnection {
  /**
   * The provider part of a model name, as in id:model
   */
  id: string;
  preset: string;
  label: string;
  base_url?: string | null;
  /**
   * The key's last four characters, when one is stored
   */
  key_hint?: string | null;
  /**
   * The models chosen for the model list
   */
  models: ProviderModel[];
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ProviderModel".
 */
export interface ProviderModel {
  id: string;
  name: string;
  context_window?: number | null;
  max_output?: number | null;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ChatModelUpdate".
 */
export interface ChatModelUpdate {
  /**
   * Leave empty to answer with the map model
   */
  model: string | null;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "AgentsOut".
 */
export interface AgentsOut {
  presets: AgentPreset[];
  agents: AgentConnection[];
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "AgentPreset".
 */
export interface AgentPreset {
  id: string;
  label: string;
  /**
   * The program and its arguments, as typed in a terminal
   */
  command: string;
  /**
   * How to install it, when it is a separate package
   */
  install?: string | null;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "AgentConnection".
 */
export interface AgentConnection {
  /**
   * The provider part of the chat model name, as in id:agent for its own default
   */
  id: string;
  preset: string;
  label: string;
  command: string;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "AgentIn".
 */
export interface AgentIn {
  preset: string;
  label?: string | null;
  command: string;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "AgentCheck".
 */
export interface AgentCheck {
  command: string;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "AgentFound".
 */
export interface AgentFound {
  name: string;
  version?: string | null;
}
/**
 * The models an agent offers through its own account, read from a session it opens and closes unused.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "AgentModels".
 */
export interface AgentModels {
  agent: string;
  /**
   * The agent's own default
   */
  current?: string | null;
  options: AgentModelOption[];
  /**
   * Values listed since the reader last looked
   */
  new?: string[];
  /**
   * Kept from an earlier listing; ask again with fresh to update
   */
  stale?: boolean;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "AgentModelOption".
 */
export interface AgentModelOption {
  /**
   * The model part of the chat model name, as in agent-id:value
   */
  value: string;
  name: string;
}
/**
 * Asks a provider for its models, with a new key or the one stored for a connection.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ProviderProbe".
 */
export interface ProviderProbe {
  preset: string;
  base_url?: string | null;
  api_key?: string | null;
  /**
   * Use this connection's stored key and address
   */
  connection?: string | null;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ProviderModels".
 */
export interface ProviderModels {
  models: ProviderModel[];
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ConnectionIn".
 */
export interface ConnectionIn {
  preset: string;
  label?: string | null;
  base_url?: string | null;
  /**
   * Leave out to keep the stored key
   */
  api_key?: string | null;
  /**
   * @minItems 1
   * @maxItems 500
   */
  models: [ProviderModel, ...ProviderModel[]];
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "AutoMapUpdate".
 */
export interface AutoMapUpdate {
  auto_map: boolean;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ZoteroStatus".
 */
export interface ZoteroStatus {
  found: boolean;
  path: string;
  /**
   * Where Paprish looks when no folder is chosen
   */
  default_path?: string;
  error?: string | null;
  collections?: ZoteroCollection[];
  /**
   * Items with a PDF that can be imported
   */
  with_pdf?: number;
  without_pdf?: number;
  /**
   * Items already in the library
   */
  imported?: number;
  /**
   * The zotero.org user whose library this is, for the web
   */
  account?: string | null;
  /**
   * Whether PDFs can be fetched; a web key may read only the records
   */
  files?: boolean;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ZoteroCollection".
 */
export interface ZoteroCollection {
  key: string;
  /**
   * With its parents, as 'Parent / Child'
   */
  name: string;
  items: number;
  with_pdf: number;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ZoteroFolder".
 */
export interface ZoteroFolder {
  /**
   * Zotero's data folder, the one holding zotero.sqlite
   */
  path: string;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ZoteroWebKey".
 */
export interface ZoteroWebKey {
  /**
   * A private key made at zotero.org/settings/keys
   */
  key: string;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ZoteroImport".
 */
export interface ZoteroImport {
  source?: "computer" | "web";
  /**
   * Collection keys; empty means the whole library
   */
  collections?: string[];
  /**
   * Bring Zotero highlights and notes across
   */
  annotations?: boolean;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ZoteroImportResult".
 */
export interface ZoteroImportResult {
  added: number;
  /**
   * Already in the library
   */
  skipped: number;
  without_pdf: number;
  annotations: number;
  /**
   * Titles that could not be imported, with the reason
   */
  failed?: string[];
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "BuildRequest".
 */
export interface BuildRequest {
  /**
   * Papers to build maps for, in this order
   *
   * @minItems 1
   * @maxItems 500
   */
  ids: [string, ...string[]];
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ChatMessage".
 */
export interface ChatMessage {
  id: string;
  paper_id: string;
  chat_id: string;
  role: "user" | "assistant";
  content: string;
  /**
   * The selected passage or topic a question was about
   */
  context?: string | null;
  citations?: ChatCitation[];
  /**
   * Figures the answer points to, copied by code
   */
  figures?: ChatFigure[];
  /**
   * What the answer taught that is worth a question, as a phrase
   */
  study?: string | null;
  /**
   * Ids of cards written because the reader asked
   */
  cards?: string[];
  model?: string | null;
  /**
   * The model's reasoning before it answered, when it shows it
   */
  thinking?: string | null;
  /**
   * An answer is saved as it is written, so a reader who comes back sees it
   */
  status?: "writing" | "done";
  created_at: string;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ChatCitation".
 */
export interface ChatCitation {
  sentence_id: string;
  /**
   * Copied from the document by code, never written by the model
   */
  quote: string;
  page: number;
  bboxes?: BBox[];
}
/**
 * A figure or table an answer points to, copied from the paper by code.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ChatFigure".
 */
export interface ChatFigure {
  id: string;
  /**
   * e.g. 'Figure 1', 'Table 2'
   */
  label: string;
  kind?: "figure" | "table";
  caption?: string | null;
  page: number;
  bboxes?: BBox[];
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ChatAsk".
 */
export interface ChatAsk {
  question: string;
  /**
   * Dictated, so terms may be misheard
   */
  spoken?: boolean;
  /**
   * Leave out to start a new conversation
   */
  chat_id?: string | null;
  context_kind?: ("selection" | "topic" | "picture") | null;
  context?: string | null;
  /**
   * A part of a page the reader cut out, for a model that can see; never saved
   */
  image?: string | null;
}
/**
 * A piece of an answer: the text so far, reasoning and text, then the saved message or an error.
 *
 * Kind cards means the reader asked for questions, which are now being written.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ChatEvent".
 */
export interface ChatEvent {
  kind: "question" | "writing" | "thinking" | "text" | "cards" | "answer" | "error";
  text?: string;
  message?: ChatMessage | null;
}
/**
 * One conversation about a paper; a paper can have several.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ChatThread".
 */
export interface ChatThread {
  id: string;
  paper_id: string;
  title: string;
  /**
   * An answer is being written in it now
   */
  writing?: boolean;
  created_at: string;
  updated_at: string;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ChatRename".
 */
export interface ChatRename {
  title: string;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "ChatSuggestions".
 */
export interface ChatSuggestions {
  /**
   * First questions to offer about this paper; empty when none could be made
   */
  questions: string[];
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "LibraryAsk".
 */
export interface LibraryAsk {
  question: string;
  /**
   * The conversation to continue; none starts one
   */
  thread_id?: string | null;
  /**
   * Dictated, so terms may be misheard
   */
  spoken?: boolean;
}
/**
 * One conversation with the library assistant.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "LibraryThread".
 */
export interface LibraryThread {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}
/**
 * A piece of an answer across the library: reasoning and text as written, then the checked answer or an error.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "LibraryEvent".
 */
export interface LibraryEvent {
  kind: "thinking" | "text" | "step" | "answer" | "error";
  text?: string;
  answer?: LibraryAnswer | null;
  /**
   * With kind step: a look-up starting (no result yet) or finished, by index
   */
  step?: AssistantStep | null;
  index?: number;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "LibraryAnswer".
 */
export interface LibraryAnswer {
  /**
   * Set once saved
   */
  id?: string;
  thread_id?: string;
  question?: string;
  created_at?: string | null;
  /**
   * Citations are written [paper_id:s0042]
   */
  content: string;
  citations?: LibraryCitation[];
  /**
   * How many papers the passages given to the model came from
   */
  papers: number;
  model: string;
  /**
   * The look-ups made before answering
   */
  steps?: AssistantStep[];
  thinking?: string | null;
  proposal?: LibraryProposal | null;
  suggestions?: PaperSuggestion[];
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "LibraryCitation".
 */
export interface LibraryCitation {
  paper_id: string;
  title: string;
  sentence_id: string;
  /**
   * Copied from the document by code, never written by the model
   */
  quote: string;
  page: number;
  bboxes?: BBox[];
}
/**
 * One look-up the library assistant made, in plain words.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "AssistantStep".
 */
export interface AssistantStep {
  /**
   * What it did, e.g. 'Searched the papers for "edge offloading"'
   */
  label: string;
  /**
   * What came back, e.g. '12 sentences from 5 papers'; empty while running
   */
  result?: string;
  error?: boolean;
  /**
   * What the tool returned, as the reader may read it
   */
  detail?: string;
}
/**
 * Changes the assistant proposed; made only when the reader applies them, and undone as one step.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "LibraryProposal".
 */
export interface LibraryProposal {
  changes: LibraryChange[];
  state?: "proposed" | "applied" | "undone";
  /**
   * Each changed paper's folders and tags just before the changes were applied
   */
  before?: {
    [k: string]: PaperFiling;
  };
}
/**
 * One change to how a paper is filed, proposed by the assistant.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "LibraryChange".
 */
export interface LibraryChange {
  paper_id: string;
  title: string;
  action: "move_to_folder" | "add_to_folder" | "remove_from_folder" | "add_tag" | "remove_tag";
  /**
   * The folder path or the tag
   */
  value: string;
}
/**
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "PaperFiling".
 */
export interface PaperFiling {
  collections: string[];
  tags: string[];
}
/**
 * A paper outside the library the assistant suggests, found on arXiv or OpenAlex.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "PaperSuggestion".
 */
export interface PaperSuggestion {
  title: string;
  authors?: string[];
  year?: number | null;
  abstract?: string | null;
  /**
   * Set when it can be added from arXiv
   */
  arxiv_id?: string | null;
  doi?: string | null;
  /**
   * Its page, to read about it outside Paprish
   */
  url?: string | null;
  cited_by?: number | null;
  source?: string;
  /**
   * Why the assistant suggests it
   */
  why?: string;
  /**
   * The library's copy, when it is already there
   */
  paper_id?: string | null;
}
/**
 * A voice or dictation model the reader can download and run on this computer.
 *
 * This interface was referenced by `LibraryContract`'s JSON-Schema
 * via the `definition` "SpeechPart".
 */
export interface SpeechPart {
  id: "voice" | "dictation" | "dictation-europe";
  /**
   * Bytes of the whole download
   */
  size: number;
  /**
   * Bytes already here, also after a download that stopped
   */
  done: number;
  state: "absent" | "downloading" | "ready";
  error?: string | null;
}

"""Records the API serves about the library, processing jobs and the reader's own highlights and notes."""

from __future__ import annotations

from datetime import date, datetime
from enum import StrEnum
from typing import Any, Literal

from pydantic import Field, model_validator

from papergraph.base import BBox, Strict
from papergraph.cards import CardAnswer, CardEdit, CardIn, DailyCards, Deck, Defence, DefenceIn, Judgement
from papergraph.graph import SourceSpan
from papergraph.kinds import PaperKind, guess


class PaperStatus(StrEnum):
    FETCHING = "fetching"
    PARSING = "parsing"
    EXTRACTING = "extracting"
    VERIFYING = "verifying"
    READY = "ready"
    FAILED = "failed"


class JobEvent(Strict):
    stage: str
    percent: float = Field(ge=0, le=100)
    message: str = ""
    status: Literal["running", "done", "failed"] = "running"


class PaperRecord(Strict):
    id: str
    title: str
    authors: list[str] = Field(default_factory=list)
    year: int | None = None
    venue: str | None = None
    arxiv_id: str | None = None
    doi: str | None = None
    abstract: str | None = None
    kind: PaperKind = Field(default="document", description="Zotero's item type when imported, else guessed")
    source: Literal["upload", "arxiv", "sample", "zotero"]
    tags: list[str] = Field(default_factory=list)
    collections: list[str] = Field(default_factory=list, description="Zotero collections, as 'Parent / Child'")
    status: PaperStatus
    error: str | None = None
    page_count: int | None = None
    has_pdf: bool = False
    has_document: bool = False
    graph_version: int | None = Field(default=None, description="Newest stored graph, None until one exists")
    job_id: str | None = Field(default=None, description="The running job, if any")
    progress: JobEvent | None = None
    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = Field(default=None, description="When it went to the trash, if it is there")
    merged_into: str | None = Field(default=None, description="The copy that took over this one's notes and highlights")

    @model_validator(mode="before")
    @classmethod
    def _guess_kind(cls, data: object) -> object:
        if isinstance(data, dict) and not data.get("kind"):
            return {**data, "kind": guess(data.get("venue"), data.get("arxiv_id"))}
        return data


class PaperCreated(Strict):
    paper: PaperRecord
    job_id: str | None = Field(description="None when the paper was already in the library")


class DuplicateCopy(Strict):
    """One copy of a paper, with what the reader has made in it."""

    paper: PaperRecord
    highlights: int = 0
    chats: int = 0
    has_notes: bool = False
    read_seconds: int = 0


class DuplicateGroup(Strict):
    copies: list[DuplicateCopy] = Field(min_length=2, description="The one best kept comes first")


class MergeRequest(Strict):
    keep: str
    others: list[str] = Field(min_length=1, max_length=50)


class NotDuplicates(Strict):
    papers: list[str] = Field(min_length=2, max_length=51)
    apart: bool = Field(default=True, description="False takes the answer back")


class ArxivRequest(Strict):
    url: str = Field(min_length=4, description="An arXiv id or any arxiv.org link: abs, pdf or html")


HighlightColor = Literal["yellow", "red", "green", "blue", "purple", "orange", "gray"]


class AnnotationIn(Strict):
    kind: Literal["highlight", "note"] = "highlight"
    page: int = Field(ge=1)
    bboxes: list[BBox] = Field(default_factory=list)
    quote: str | None = Field(default=None, description="The highlighted text")
    color: HighlightColor = "yellow"
    comment: str = ""
    node_id: str | None = Field(default=None, description="A map topic this note is attached to")


class Annotation(AnnotationIn):
    id: str
    paper_id: str
    created_at: datetime
    updated_at: datetime


class NoteSave(Strict):
    version: int = Field(ge=0, description="The version this save builds on; 0 makes a new note")
    title: str = Field(default="", max_length=300)
    doc: dict[str, Any] = Field(description="The editor's document as ProseMirror JSON")
    text: str = Field(default="", max_length=1_000_000, description="Markdown made from doc, for search and export")


class Note(Strict):
    id: str
    paper_id: str | None = Field(description="None for a note that belongs to no paper")
    title: str
    doc: dict[str, Any]
    text: str
    version: int
    created_at: datetime
    updated_at: datetime


class NotePicture(Strict):
    src: str = Field(description="Where the picture is served, relative to the API")


class NoteHit(Strict):
    """A passage of a notebook, or a highlight, found by a notes search."""

    paper_id: str
    kind: Literal["notebook", "highlight"]
    block: int | None = Field(description="The notebook's top-level block the passage is")
    annotation_id: str | None
    text: str


class ReadingBeat(Strict):
    """Seconds spent on each page since the last beat, added to what is kept."""

    day: date = Field(description="The reader's own calendar day, which the server cannot know")
    pages: dict[int, int] = Field(min_length=1, max_length=500, description="Seconds by page number")

    @model_validator(mode="after")
    def _sane(self) -> ReadingBeat:
        if any(page < 1 or not 0 < seconds <= 86_400 for page, seconds in self.pages.items()):
            raise ValueError("pages start at 1 and take between a second and a day")
        return self


class PaperReading(Strict):
    """How long a paper has been read."""

    today: int
    pages: dict[int, int] = Field(description="Seconds by page number, over every day")


class ReadingDay(Strict):
    day: date
    seconds: int


class AnnotationPatch(Strict):
    color: HighlightColor | None = None
    comment: str | None = None
    node_id: str | None = None


class LensTopic(Strict):
    node_id: str
    label: str = Field(max_length=300)
    summary: str | None = Field(default=None, max_length=2000)


LensKind = Literal["newcomer", "expert"]


class Lens(Strict):
    """The map's topics reworded for one kind of reader; the built map is left as it was."""

    kind: LensKind
    version: int = Field(description="The map version it rewords")
    topics: list[LensTopic]
    model: str


class AddedTopic(Strict):
    """A topic the reader put on the map, such as a chat answer."""

    label: str = Field(max_length=300)
    summary: str = Field(default="", max_length=8000)
    spans: list[SourceSpan] = Field(default_factory=list)


class MapEditIn(Strict):
    """The reader's change to one topic, kept apart from the built map so a rebuild never loses it."""

    label: str | None = Field(default=None, max_length=300, description="A new name; null keeps the map's")
    importance: float | None = Field(default=None, ge=0, le=1, description="A new rank; null keeps the map's")
    hidden: bool = Field(default=False, description="Left off the map, with everything inside it")
    note: str = Field(default="", max_length=4000)
    anchor_type: str = Field(description="The topic's type when edited, to find it again after a rebuild")
    anchor_label: str = Field(description="The topic's built name when edited")
    anchor_sentences: list[str] = Field(default_factory=list, description="The sentences the topic came from")
    added: AddedTopic | None = Field(default=None, description="A new topic; the anchor then names where it hangs")


class MapEdit(MapEditIn):
    paper_id: str
    node_id: str
    updated_at: datetime


class Term(Strict):
    term: str = Field(description="As the reader should see it, e.g. 'Scaled dot-product attention'")
    forms: list[str] = Field(min_length=1, description="Spellings that occur in the paper, abbreviations included")
    meaning: str = Field(description="Written by the model, not a quote")
    sentence_id: str | None = Field(default=None, description="The sentence that explains it best")


class Glossary(Strict):
    terms: list[Term]
    model: str | None = None


class PaperPatch(Strict):
    title: str | None = Field(default=None, min_length=1, max_length=500)
    collections: list[str] | None = Field(
        default=None, max_length=100, description="Folder paths like 'Parent / Child'; replaces the paper's folders"
    )


class FolderIn(Strict):
    path: str = Field(min_length=1, max_length=500, description="Like 'Parent / Child'")


class FolderRename(Strict):
    path: str = Field(min_length=1, max_length=500)
    to: str = Field(min_length=1, max_length=500, description="The new full path, which may sit under another parent")


class MapVersion(Strict):
    version: int
    model: str | None = None
    created_at: datetime


class ModelChoice(Strict):
    ref: str = Field(description="provider:model")
    name: str
    provider: str
    local: bool = Field(description="Runs on the user's own server, so it costs nothing per paper")
    context_window: int | None = Field(
        default=None, description="Tokens the model reads at once, when the provider says"
    )
    agent: bool = Field(default=False, description="An agent harness, which runs its own models on its own account")


class AppStatus(Strict):
    """What the settings page shows: which services answer, and the model that builds maps."""

    database: bool
    reader_ready: bool = Field(default=False, description="The PDF reader's model is downloaded")
    model_ready: bool = Field(description="The chosen model is offered by a provider that answers")
    model: str
    choices: list[ModelChoice]
    auto_map: bool = Field(default=False, description="Build the map as soon as a paper is added")
    chat_model: str | None = Field(default=None, description="Answers questions; the map model when unset")


class ModelUpdate(Strict):
    model: str


class ChatModelUpdate(Strict):
    model: str | None = Field(description="Leave empty to answer with the map model")


class AgentPreset(Strict):
    id: str
    label: str
    command: str = Field(description="The program and its arguments, as typed in a terminal")
    install: str | None = Field(default=None, description="How to install it, when it is a separate package")


class AgentConnection(Strict):
    id: str = Field(description="The provider part of the chat model name, as in id:agent for its own default")
    preset: str
    label: str
    command: str


class AgentsOut(Strict):
    presets: list[AgentPreset]
    agents: list[AgentConnection]


class AgentIn(Strict):
    preset: str
    label: str | None = Field(default=None, max_length=100)
    command: str = Field(min_length=1, max_length=1000)


class AgentCheck(Strict):
    command: str = Field(min_length=1, max_length=1000)


class AgentFound(Strict):
    name: str
    version: str | None = None


class AgentModelOption(Strict):
    value: str = Field(description="The model part of the chat model name, as in agent-id:value")
    name: str


class AgentModels(Strict):
    """The models an agent offers through its own account, read from a session it opens and closes unused."""

    agent: str
    current: str | None = Field(default=None, description="The agent's own default")
    options: list[AgentModelOption]
    new: list[str] = Field(default_factory=list, description="Values listed since the reader last looked")
    stale: bool = Field(default=False, description="Kept from an earlier listing; ask again with fresh to update")


class ProviderPreset(Strict):
    """A provider Settings can connect: a hosted API or any OpenAI-compatible server."""

    id: str
    label: str
    base_url: str | None = None
    needs_key: bool
    keys_url: str | None = Field(default=None, description="Where the provider hands out API keys")


class ProviderModel(Strict):
    id: str
    name: str
    context_window: int | None = None
    max_output: int | None = None


class ProviderConnection(Strict):
    """A connected provider; the key itself never leaves the server."""

    id: str = Field(description="The provider part of a model name, as in id:model")
    preset: str
    label: str
    base_url: str | None = None
    key_hint: str | None = Field(default=None, description="The key's last four characters, when one is stored")
    models: list[ProviderModel] = Field(description="The models chosen for the model list")


class ProvidersOut(Strict):
    presets: list[ProviderPreset]
    connections: list[ProviderConnection]


class ProviderProbe(Strict):
    """Asks a provider for its models, with a new key or the one stored for a connection."""

    preset: str
    base_url: str | None = Field(default=None, max_length=500)
    api_key: str | None = Field(default=None, max_length=1000)
    connection: str | None = Field(default=None, description="Use this connection's stored key and address")


class ProviderModels(Strict):
    models: list[ProviderModel]


class ConnectionIn(Strict):
    preset: str
    label: str | None = Field(default=None, max_length=100)
    base_url: str | None = Field(default=None, max_length=500)
    api_key: str | None = Field(default=None, max_length=1000, description="Leave out to keep the stored key")
    models: list[ProviderModel] = Field(min_length=1, max_length=500)


class ZoteroCollection(Strict):
    key: str
    name: str = Field(description="With its parents, as 'Parent / Child'")
    items: int
    with_pdf: int


class ZoteroStatus(Strict):
    found: bool
    path: str
    default_path: str = Field(default="", description="Where Paprish looks when no folder is chosen")
    error: str | None = None
    collections: list[ZoteroCollection] = Field(default_factory=list)
    with_pdf: int = Field(default=0, description="Items with a PDF that can be imported")
    without_pdf: int = 0
    imported: int = Field(default=0, description="Items already in the library")
    account: str | None = Field(default=None, description="The zotero.org user whose library this is, for the web")
    files: bool = Field(default=True, description="Whether PDFs can be fetched; a web key may read only the records")


class ZoteroFolder(Strict):
    path: str = Field(min_length=1, max_length=4096, description="Zotero's data folder, the one holding zotero.sqlite")


class ZoteroWebKey(Strict):
    key: str = Field(min_length=8, max_length=100, description="A private key made at zotero.org/settings/keys")


class ZoteroImport(Strict):
    source: Literal["computer", "web"] = "computer"
    collections: list[str] = Field(default_factory=list, description="Collection keys; empty means the whole library")
    annotations: bool = Field(default=True, description="Bring Zotero highlights and notes across")


class ZoteroImportResult(Strict):
    added: int
    skipped: int = Field(description="Already in the library")
    without_pdf: int
    annotations: int
    failed: list[str] = Field(default_factory=list, description="Titles that could not be imported, with the reason")


class AutoMapUpdate(Strict):
    auto_map: bool


class BuildRequest(Strict):
    ids: list[str] = Field(min_length=1, max_length=500, description="Papers to build maps for, in this order")


class ChatCitation(Strict):
    sentence_id: str
    quote: str = Field(description="Copied from the document by code, never written by the model")
    page: int = Field(ge=1)
    bboxes: list[BBox] = Field(default_factory=list)


class ChatFigure(Strict):
    """A figure or table an answer points to, copied from the paper by code."""

    id: str
    label: str = Field(description="e.g. 'Figure 1', 'Table 2'")
    kind: Literal["figure", "table"] = "figure"
    caption: str | None = None
    page: int = Field(ge=1)
    bboxes: list[BBox] = Field(default_factory=list)


class ChatThread(Strict):
    """One conversation about a paper; a paper can have several."""

    id: str
    paper_id: str
    title: str
    writing: bool = Field(default=False, description="An answer is being written in it now")
    created_at: datetime
    updated_at: datetime


class ChatRename(Strict):
    title: str = Field(min_length=1, max_length=200)


class ChatSuggestions(Strict):
    questions: list[str] = Field(description="First questions to offer about this paper; empty when none could be made")


class ChatMessage(Strict):
    id: str
    paper_id: str
    chat_id: str
    role: Literal["user", "assistant"]
    content: str
    context: str | None = Field(default=None, description="The selected passage or topic a question was about")
    citations: list[ChatCitation] = Field(default_factory=list)
    figures: list[ChatFigure] = Field(default_factory=list, description="Figures the answer points to, copied by code")
    study: str | None = Field(default=None, description="What the answer taught that is worth a question, as a phrase")
    cards: list[str] = Field(default_factory=list, description="Ids of cards written because the reader asked")
    model: str | None = None
    thinking: str | None = Field(default=None, description="The model's reasoning before it answered, when it shows it")
    status: Literal["writing", "done"] = Field(
        default="done", description="An answer is saved as it is written, so a reader who comes back sees it"
    )
    created_at: datetime


class ChatAsk(Strict):
    question: str = Field(min_length=1, max_length=4000)
    spoken: bool = Field(default=False, description="Dictated, so terms may be misheard")
    chat_id: str | None = Field(default=None, description="Leave out to start a new conversation")
    context_kind: Literal["selection", "topic", "picture"] | None = None
    context: str | None = Field(default=None, max_length=8000)
    image: str | None = Field(
        default=None,
        max_length=8_000_000,
        pattern=r"^data:image/(png|jpeg);base64,[A-Za-z0-9+/=]+$",
        description="A part of a page the reader cut out, for a model that can see; never saved",
    )


class ChatEvent(Strict):
    """A piece of an answer: the text so far, reasoning and text, then the saved message or an error.

    Kind cards means the reader asked for questions, which are now being written.
    """

    kind: Literal["question", "writing", "thinking", "text", "cards", "answer", "error"]
    text: str = ""
    message: ChatMessage | None = None


class LibraryAsk(Strict):
    question: str = Field(min_length=1, max_length=4000)
    thread_id: str | None = Field(default=None, description="The conversation to continue; none starts one")
    spoken: bool = Field(default=False, description="Dictated, so terms may be misheard")


class LibraryCitation(Strict):
    paper_id: str
    title: str
    sentence_id: str
    quote: str = Field(description="Copied from the document by code, never written by the model")
    page: int = Field(ge=1)
    bboxes: list[BBox] = Field(default_factory=list)


class AssistantStep(Strict):
    """One look-up the library assistant made, in plain words."""

    label: str = Field(description="What it did, e.g. 'Searched the papers for \"edge offloading\"'")
    result: str = Field(
        default="", description="What came back, e.g. '12 sentences from 5 papers'; empty while running"
    )
    error: bool = False
    detail: str = Field(default="", description="What the tool returned, as the reader may read it")


class LibraryChange(Strict):
    """One change to how a paper is filed, proposed by the assistant."""

    paper_id: str
    title: str
    action: Literal["move_to_folder", "add_to_folder", "remove_from_folder", "add_tag", "remove_tag"]
    value: str = Field(min_length=1, description="The folder path or the tag")


class PaperFiling(Strict):
    collections: list[str]
    tags: list[str]


class LibraryProposal(Strict):
    """Changes the assistant proposed; made only when the reader applies them, and undone as one step."""

    changes: list[LibraryChange]
    state: Literal["proposed", "applied", "undone"] = "proposed"
    before: dict[str, PaperFiling] = Field(
        default_factory=dict, description="Each changed paper's folders and tags just before the changes were applied"
    )


class PaperSuggestion(Strict):
    """A paper outside the library the assistant suggests, found on arXiv or OpenAlex."""

    title: str
    authors: list[str] = Field(default_factory=list)
    year: int | None = None
    abstract: str | None = None
    arxiv_id: str | None = Field(default=None, description="Set when it can be added from arXiv")
    doi: str | None = None
    url: str | None = Field(default=None, description="Its page, to read about it outside Paprish")
    cited_by: int | None = None
    source: str = ""
    why: str = Field(default="", description="Why the assistant suggests it")
    paper_id: str | None = Field(default=None, description="The library's copy, when it is already there")


class LibraryThread(Strict):
    """One conversation with the library assistant."""

    id: str
    title: str
    created_at: datetime
    updated_at: datetime


class LibraryAnswer(Strict):
    id: str = Field(default="", description="Set once saved")
    thread_id: str = ""
    question: str = ""
    created_at: datetime | None = None
    content: str = Field(description="Citations are written [paper_id:s0042]")
    citations: list[LibraryCitation] = Field(default_factory=list)
    papers: int = Field(description="How many papers the passages given to the model came from")
    model: str
    steps: list[AssistantStep] = Field(default_factory=list, description="The look-ups made before answering")
    thinking: str | None = None
    proposal: LibraryProposal | None = None
    suggestions: list[PaperSuggestion] = Field(default_factory=list)


class LibraryEvent(Strict):
    """A piece of an answer across the library: reasoning and text as written, then the checked answer or an error."""

    kind: Literal["thinking", "text", "step", "answer", "error"]
    text: str = ""
    answer: LibraryAnswer | None = None
    step: AssistantStep | None = Field(
        default=None, description="With kind step: a look-up starting (no result yet) or finished, by index"
    )
    index: int = 0


class SpeechPart(Strict):
    """A voice or dictation model the reader can download and run on this computer."""

    id: Literal["voice", "dictation", "dictation-europe"]
    size: int = Field(description="Bytes of the whole download")
    done: int = Field(description="Bytes already here, also after a download that stopped")
    state: Literal["absent", "downloading", "ready"]
    error: str | None = None


class LibraryContract(Strict):
    """Bundles the API records into one JSON Schema for TypeScript generation; never sent on the wire."""

    paper: PaperRecord
    created: PaperCreated
    duplicate_group: DuplicateGroup
    merge_request: MergeRequest
    not_duplicates: NotDuplicates
    event: JobEvent
    arxiv: ArxivRequest
    annotation: Annotation
    annotation_in: AnnotationIn
    annotation_patch: AnnotationPatch
    note: Note
    note_save: NoteSave
    note_hit: NoteHit
    note_picture: NotePicture
    reading_beat: ReadingBeat
    paper_reading: PaperReading
    reading_day: ReadingDay
    deck: Deck
    card_in: CardIn
    card_edit: CardEdit
    card_answer: CardAnswer
    daily_cards: DailyCards
    defence: Defence
    defence_in: DefenceIn
    judgement: Judgement
    map_edit: MapEdit
    map_edit_in: MapEditIn
    added_topic: AddedTopic
    lens: Lens
    paper_patch: PaperPatch
    folder_in: FolderIn
    folder_rename: FolderRename
    glossary: Glossary
    map_version: MapVersion
    app_status: AppStatus
    model_update: ModelUpdate
    providers: ProvidersOut
    chat_model_update: ChatModelUpdate
    agents: AgentsOut
    agent_in: AgentIn
    agent_check: AgentCheck
    agent_found: AgentFound
    agent_models: AgentModels
    provider_probe: ProviderProbe
    provider_models: ProviderModels
    connection_in: ConnectionIn
    auto_map_update: AutoMapUpdate
    zotero_status: ZoteroStatus
    zotero_folder: ZoteroFolder
    zotero_web_key: ZoteroWebKey
    zotero_import: ZoteroImport
    zotero_result: ZoteroImportResult
    build: BuildRequest
    chat_message: ChatMessage
    chat_ask: ChatAsk
    chat_event: ChatEvent
    chat_thread: ChatThread
    chat_rename: ChatRename
    chat_suggestions: ChatSuggestions
    library_ask: LibraryAsk
    library_thread: LibraryThread
    library_event: LibraryEvent
    speech_part: SpeechPart

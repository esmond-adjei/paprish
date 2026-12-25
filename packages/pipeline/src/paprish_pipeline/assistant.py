"""The library assistant: a model that looks things up across the library with tools before it answers."""

import json
import re
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

from papergraph import (
    DocModel,
    LibraryChange,
    LibraryCitation,
    NodeType,
    PaperGraph,
    PaperRecord,
    PaperSuggestion,
    Sentence,
)
from paprish_llm import (
    ChatTurn,
    ModelSelector,
    Stage,
    Step,
    Thought,
    Tool,
    ToolCall,
    ToolProvider,
    ToolRequest,
    ToolResult,
    ToolsUnsupportedError,
)
from paprish_pipeline import library
from paprish_pipeline.extract.spans import sentence_id, single_markers
from paprish_pipeline.prompts import prompt
from paprish_pipeline.sources.discover import Found

MAX_STEPS = 8
LISTED = 60
OVERVIEW_TOPICS = 14
MARKER = re.compile(r"\s*\[(\d+):(s\d{4})\]")
ACTIONS = {
    "move_to_folder": "Move {title} to {value}",
    "add_to_folder": "Add {title} to {value}",
    "remove_from_folder": "Take {title} out of {value}",
    "add_tag": "Tag {title} {value}",
    "remove_tag": "Remove the tag {value} from {title}",
}
SEP = " / "
KINDS = (NodeType.QUESTION, NodeType.CLAIM, NodeType.METHOD, NodeType.RESULT, NodeType.LIMITATION)


@dataclass(frozen=True)
class Using:
    """A tool call has started."""

    index: int
    label: str


@dataclass(frozen=True)
class Used:
    index: int
    label: str
    result: str
    error: bool = False
    detail: str = ""


@dataclass(frozen=True)
class Done:
    text: str
    model: str


Event = str | Thought | Using | Used | Done

SHOWN = 4000
ABSTRACT = 600
_FOR_MODEL = re.compile(r"\[\d+:s\d{4}\] ?|^PAPER \d+: |^\d+\. ", re.MULTILINE)


def readable(content: str) -> str:
    """A tool's result without the numbers and sentence ids only the model uses, cut to a readable length."""
    text = _FOR_MODEL.sub("", content).strip()
    return text if len(text) <= SHOWN else text[:SHOWN].rsplit("\n", 1)[0] + "\n…"


@dataclass
class Source:
    """What the assistant may read; the API supplies it."""

    papers: list[PaperRecord]
    document: Callable[[str], Awaitable[DocModel | None]]
    graph: Callable[[str], Awaitable[PaperGraph | None]]
    nearest: Callable[[list[library.Paper], str], Awaitable[list[tuple[str, str]] | None]]
    folders: list[str] = field(default_factory=list)
    discover: Callable[[str], Awaitable[list[Found]]] | None = None


@dataclass
class Outcome:
    content: str
    result: str
    error: bool = False


def _schema(properties: dict[str, Any], required: list[str]) -> dict[str, Any]:
    return {"type": "object", "properties": properties, "required": required, "additionalProperties": False}


TOOLS = [
    Tool(
        "list_papers",
        "Lists papers in the library with their number, year, authors, folders, tags and whether a map exists. "
        "Use it to see what the library holds, or to find a paper by words in its title.",
        _schema(
            {
                "words": {"type": "string", "description": "Only papers whose title holds these words"},
                "folder": {"type": "string", "description": "Only papers in this folder, as 'Parent / Child'"},
            },
            [],
        ),
    ),
    Tool(
        "search_passages",
        "Searches the text of every paper for sentences about a topic and returns the best ones with their "
        "neighbours, marked like [3:s0042] (paper 3, sentence s0042).",
        _schema({"query": {"type": "string", "description": "What to look for, in a few words"}}, ["query"]),
    ),
    Tool(
        "paper_overview",
        "One paper's details, abstract and the main points of its map (question, claims, methods, results, "
        "limits), each with a sentence marker.",
        _schema({"paper": {"type": "integer", "description": "The paper's number"}}, ["paper"]),
    ),
    Tool(
        "propose_changes",
        "Proposes changes to how papers are filed: moving a paper to a folder (out of its others), adding it to "
        "or removing it from a folder, or adding or removing a tag. Nothing changes until the reader presses "
        "Apply on the proposal, and they can undo it. Folders are paths like 'Parent / Child'; a new one is made "
        "when needed. Nothing can be deleted.",
        _schema(
            {
                "changes": {
                    "type": "array",
                    "items": _schema(
                        {
                            "paper": {"type": "integer", "description": "The paper's number"},
                            "action": {"type": "string", "enum": list(ACTIONS)},
                            "value": {"type": "string", "description": "The folder path or the tag"},
                        },
                        ["paper", "action", "value"],
                    ),
                }
            },
            ["changes"],
        ),
    ),
    Tool(
        "find_papers",
        "Searches arXiv and OpenAlex for papers outside the library and returns candidates numbered like C1, "
        "with year, authors, citation count and abstract, and whether the library already has them.",
        _schema({"query": {"type": "string", "description": "The topic, in a few words"}}, ["query"]),
    ),
    Tool(
        "suggest_papers",
        "Shows the reader the candidates from find_papers worth reading, as cards they can add to the library "
        "with one click. Call it once, with the best few.",
        _schema(
            {
                "papers": {
                    "type": "array",
                    "items": _schema(
                        {
                            "candidate": {"type": "string", "description": "Its number, like C3"},
                            "why": {"type": "string", "description": "One sentence on why it fits the request"},
                        },
                        ["candidate", "why"],
                    ),
                }
            },
            ["papers"],
        ),
    ),
    Tool(
        "read_sentences",
        "Reads given sentences of a paper with the sentences around them, to check or quote a passage.",
        _schema(
            {
                "paper": {"type": "integer", "description": "The paper's number"},
                "sentences": {"type": "array", "items": {"type": "string"}, "description": "Ids like s0042"},
            },
            ["paper", "sentences"],
        ),
    ),
]


def _items(value: Any) -> list[Any]:
    """A list argument, which smaller models may send as JSON text; anything else is no items."""
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except ValueError:
            return []
    return value if isinstance(value, list) else []


def _problem(p: PaperRecord | None, action: str, value: str) -> str:
    """Why a proposed change cannot be made, or "" when it can."""
    if p is None:
        return "no such paper"
    if action not in ACTIONS:
        return "unknown action"
    if not value:
        return "no folder or tag named"
    if action == "remove_from_folder" and value not in p.collections:
        return "it is not in that folder"
    if action == "remove_tag" and value not in p.tags:
        return "it has no such tag"
    return ""


@dataclass
class Shelf:
    """Numbers papers as the model meets them and remembers each sentence it was shown, so citations can be checked."""

    source: Source
    number: dict[str, int] = field(default_factory=dict)
    shown: set[tuple[str, str]] = field(default_factory=set)
    docs: dict[str, DocModel] = field(default_factory=dict)
    proposed: list[LibraryChange] = field(default_factory=list)
    found: list[Found] = field(default_factory=list)
    suggested: list[PaperSuggestion] = field(default_factory=list)

    def n(self, paper_id: str) -> int:
        return self.number.setdefault(paper_id, len(self.number) + 1)

    def paper(self, n: Any) -> PaperRecord | None:
        if isinstance(n, str) and n.strip().isdecimal():
            n = int(n)
        if not isinstance(n, int):
            return None
        by_n = {v: k for k, v in self.number.items()}
        return next((p for p in self.source.papers if p.id == by_n.get(n)), None)

    async def doc(self, paper_id: str) -> DocModel | None:
        if paper_id not in self.docs and (d := await self.source.document(paper_id)):
            self.docs[paper_id] = d
        return self.docs.get(paper_id)

    def mark(self, paper_id: str, s: Sentence) -> str:
        self.shown.add((paper_id, s.id))
        return f"[{self.n(paper_id)}:{s.id}] {s.text}"

    def label(self, call: ToolCall) -> str:
        args = call.arguments or {}
        p = self.paper(args.get("paper"))
        title = f'"{p.title}"' if p else "a paper"
        match call.name:
            case "list_papers":
                where = f" in {args['folder']}" if args.get("folder") else ""
                words = f' matching "{args["words"]}"' if args.get("words") else ""
                return f"Listed the papers{where}{words}"
            case "search_passages":
                return f'Searched the papers for "{args.get("query", "")}"'
            case "paper_overview":
                return f"Read the map of {title}"
            case "read_sentences":
                return f"Read {len(_items(args.get('sentences')))} sentences of {title}"
            case "propose_changes":
                n = len(_items(args.get("changes")))
                return f"Proposed {n} change{'' if n == 1 else 's'} to the library"
            case "find_papers":
                return f'Searched arXiv and OpenAlex for "{args.get("query", "")}"'
            case "suggest_papers":
                n = len(_items(args.get("papers")))
                return f"Suggested {n} paper{'' if n == 1 else 's'}"
        return f"Used {call.name}"

    async def run(self, call: ToolCall) -> Outcome:
        if call.arguments is None:
            return Outcome(json.dumps({"INVALID_JSON": call.raw}), "The model sent arguments that were not JSON", True)
        args = call.arguments
        match call.name:
            case "list_papers":
                return self.list_papers(str(args.get("words") or ""), str(args.get("folder") or ""))
            case "search_passages":
                return await self.search(str(args.get("query") or ""))
            case "paper_overview":
                return await self.overview(args.get("paper"))
            case "read_sentences":
                return await self.read(args.get("paper"), [str(s) for s in _items(args.get("sentences"))])
            case "propose_changes":
                return self.propose(_items(args.get("changes")))
            case "find_papers":
                return await self.find(str(args.get("query") or ""))
            case "suggest_papers":
                return self.suggest(_items(args.get("papers")))
        return Outcome(f"There is no tool named {call.name}.", "No such tool", True)

    def propose(self, changes: list[Any]) -> Outcome:
        made, refused = [], []
        for raw in changes:
            c = raw if isinstance(raw, dict) else {}
            p = self.paper(c.get("paper"))
            action = str(c.get("action") or "")
            value = str(c.get("value") or "").strip()
            if action in ("move_to_folder", "add_to_folder", "remove_from_folder"):
                value = SEP.join(part.strip() for part in value.split("/") if part.strip())
            problem = _problem(p, action, value)
            if problem or p is None:
                refused.append(f"{raw}: {problem}")
                continue
            change = LibraryChange(paper_id=p.id, title=p.title, action=action, value=value)
            if change not in self.proposed:
                self.proposed.append(change)
                made.append(ACTIONS[action].format(title=f'"{p.title}"', value=value))
        lines = [*(f"Proposed: {m}." for m in made), *(f"Refused {r}." for r in refused)]
        if made:
            lines.append(
                "The reader sees these with an Apply button; nothing has changed yet. "
                "Say in one sentence what you proposed and why."
            )
        n = len(made)
        content = "\n".join(lines) or "Nothing new could be read from that list."
        return Outcome(content, f"{n} change{'' if n == 1 else 's'}", error=not made)

    def held(self, f: Found) -> PaperRecord | None:
        """The library's copy of a found paper: same arXiv id or DOI, or the same title."""
        key = library.terms(f.title)
        for p in self.source.papers:
            if (f.arxiv_id and p.arxiv_id and re.sub(r"v\d+$", "", p.arxiv_id) == f.arxiv_id) or (
                f.doi and p.doi and p.doi.lower() == f.doi.lower()
            ):
                return p
            if key and library.terms(p.title) == key:
                return p
        return None

    async def find(self, query: str) -> Outcome:
        if self.source.discover is None:
            return Outcome("Searching outside the library is not available here.", "Not available", True)
        if not query.strip():
            return Outcome("Give a few words to search for.", "No words given", True)
        try:
            found = await self.source.discover(query)
        except Exception as exc:
            return Outcome(f"The search failed: {exc}", "The search failed", True)
        if not found:
            return Outcome("Nothing found. Try other words.", "Nothing found")
        lines = []
        for f in found:
            self.found.append(f)
            n = len(self.found)
            held = self.held(f)
            details = [
                str(f.year) if f.year else "",
                ", ".join(f.authors[:3]) + (" et al." if len(f.authors) > 3 else ""),
                f"cited by {f.cited_by}" if f.cited_by is not None else "",
                f"arXiv {f.arxiv_id}" if f.arxiv_id else "not on arXiv",
                f"already in the library as paper {self.n(held.id)}" if held else "",
            ]
            head = f"C{n}. {f.title}. " + ". ".join(d for d in details if d) + "."
            lines.append(head + (f"\n   {f.abstract[:ABSTRACT]}" if f.abstract else ""))
        return Outcome("\n".join(lines), f"{len(found)} paper{'' if len(found) == 1 else 's'} found")

    def suggest(self, items: list[Any]) -> Outcome:
        made, refused = [], []
        for raw in items:
            item = raw if isinstance(raw, dict) else {}
            label = str(item.get("candidate") or "").strip().upper().removeprefix("C")
            f = self.found[int(label) - 1] if label.isdigit() and 0 < int(label) <= len(self.found) else None
            if f is None:
                refused.append(f"{raw}: no such candidate")
                continue
            if any(s.title == f.title for s in self.suggested):
                continue
            held = self.held(f)
            self.suggested.append(
                PaperSuggestion(
                    title=f.title,
                    authors=f.authors,
                    year=f.year,
                    abstract=f.abstract,
                    arxiv_id=f.arxiv_id,
                    doi=f.doi,
                    url=f.url,
                    cited_by=f.cited_by,
                    source=f.source,
                    why=str(item.get("why") or "").strip(),
                    paper_id=held.id if held else None,
                )
            )
            made.append(f.title)
        lines = [*(f"Suggested: {t}." for t in made), *(f"Refused {r}." for r in refused)]
        if made:
            lines.append("The reader sees these as cards with an Add button. Mention them briefly; do not list them.")
        n = len(made)
        content = "\n".join(lines) or "Nothing new could be read from that list."
        return Outcome(content, f"{n} paper{'' if n == 1 else 's'}", error=not made)

    def list_papers(self, words: str, folder: str) -> Outcome:
        wanted = set(library.terms(words))
        papers = [
            p
            for p in self.source.papers
            if (not wanted or wanted <= set(library.terms(p.title)))
            and (not folder or any(c == folder or c.startswith(f"{folder} / ") for c in p.collections))
        ]
        lines = []
        for p in papers[:LISTED]:
            details = [
                str(p.year) if p.year else "",
                ", ".join(p.authors[:3]) + (" et al." if len(p.authors) > 3 else ""),
                f"folders: {'; '.join(p.collections)}" if p.collections else "no folder",
                f"tags: {', '.join(p.tags)}" if p.tags else "",
                "map ready" if p.graph_version else "no map yet" if p.has_document else "not read yet",
            ]
            lines.append(f"{self.n(p.id)}. {p.title}. " + ". ".join(d for d in details if d) + ".")
        more = f"\n...and {len(papers) - LISTED} more; narrow the words or folder." if len(papers) > LISTED else ""
        if not lines:
            return Outcome("No paper matches.", "No paper matched")
        folders = f"Folders in the library: {'; '.join(self.source.folders)}.\n" if self.source.folders else ""
        n = len(papers)
        return Outcome(folders + "\n".join(lines) + more, f"{n} paper{'' if n == 1 else 's'}")

    async def search(self, query: str) -> Outcome:
        papers = [
            library.Paper(p.id, p.title, d)
            for p in self.source.papers
            if p.has_document and (d := await self.doc(p.id))
        ]
        found = library.search(papers, query, meaning=await self.source.nearest(papers, query))
        if not found.papers:
            return Outcome("No sentence matches those words. Try other words.", "Nothing matched")
        blocks = []
        for paper, sentences in found.papers:
            lines = [f"PAPER {self.n(paper.id)}: {paper.title}", *(self.mark(paper.id, s) for s in sentences)]
            blocks.append("\n".join(lines))
        count = sum(len(ss) for _, ss in found.papers)
        return Outcome("\n\n".join(blocks), f"{count} sentences from {len(found.papers)} papers")

    async def overview(self, n: Any) -> Outcome:
        p = self.paper(n)
        if p is None:
            return Outcome(f"There is no paper {n}. List or search the papers first.", "No such paper", True)
        head = [f"PAPER {n}: {p.title}", f"Year: {p.year or 'unknown'}. Authors: {', '.join(p.authors) or 'unknown'}."]
        if p.abstract:
            head.append(f"Abstract: {p.abstract}")
        graph = await self.source.graph(p.id) if p.graph_version else None
        if graph is None:
            return Outcome("\n".join([*head, "This paper has no map yet."]), "No map yet")
        topics = sorted((x for x in graph.nodes if x.type in KINDS and not x.synthetic), key=lambda x: -x.importance)[
            :OVERVIEW_TOPICS
        ]
        doc = await self.doc(p.id)
        sentences = {s.id: s for s in doc.sentences} if doc else {}
        lines = []
        for t in sorted(topics, key=lambda x: KINDS.index(x.type)):
            ids = [i for span in t.spans for i in span.sentence_ids if i in sentences][:2]
            for i in ids:
                self.shown.add((p.id, i))
            marks = "".join(f"[{n}:{i}]" for i in ids)
            lines.append(" ".join(x for x in (f"- {t.type.value}: {t.label}.", t.summary, marks) if x))
        gist = next((x for x in graph.nodes if x.id == graph.root_id), None)
        if gist and gist.summary:
            head.append(f"Gist: {gist.summary}")
        return Outcome(
            "\n".join([*head, "Main points:", *lines]), f"{len(lines)} point{'' if len(lines) == 1 else 's'}"
        )

    async def read(self, n: Any, ids: list[str]) -> Outcome:
        p = self.paper(n)
        doc = await self.doc(p.id) if p else None
        if p is None or doc is None:
            return Outcome(f"Paper {n} has no text to read.", "No text", True)
        index = {s.id: i for i, s in enumerate(doc.sentences)}
        ids = [sentence_id(re.sub(r"^\s*\[?\s*\d+\s*:", "", i)) for i in ids]
        picked = sorted({j for i in ids if i in index for j in (index[i] - 1, index[i], index[i] + 1)})
        picked = [j for j in picked if 0 <= j < len(doc.sentences)]
        if not picked:
            return Outcome(f"None of those sentences are in paper {n}.", "No such sentences", True)
        lines = [f"PAPER {n}: {p.title}", *(self.mark(p.id, doc.sentences[j]) for j in picked)]
        return Outcome("\n".join(lines), f"{len(picked)} sentences")

    def clean(self, text: str) -> str:
        """Rewrites [3:s0042] as [paper_id:s0042]; drops any marker for a sentence the model was not shown."""
        by_n = {str(v): k for k, v in self.number.items()}

        def swap(m: re.Match[str]) -> str:
            pid = by_n.get(m.group(1))
            return f" [{pid}:{m.group(2)}]" if pid and (pid, m.group(2)) in self.shown else ""

        return MARKER.sub(swap, single_markers(text)).strip()

    def citations(self, text: str) -> list[LibraryCitation]:
        papers = [library.Paper(p.id, p.title, self.docs[p.id]) for p in self.source.papers if p.id in self.docs]
        return library.citations(text, papers)


async def answer(question: str, history: list[ChatTurn], shelf: Shelf, selector: ModelSelector) -> AsyncIterator[Event]:
    """Lets the model call tools until it answers; raises ToolsUnsupportedError if it cannot take tools."""
    provider, spec = selector.for_stage(Stage.CHAT)
    if not isinstance(provider, ToolProvider):
        raise ToolsUnsupportedError(f"{spec.ref.provider} cannot call tools")
    steps: list[tuple[Step, list[ToolResult]]] = []
    done = 0
    text = ""
    for round_ in range(MAX_STEPS):
        request = ToolRequest(
            turns=[*history, ChatTurn("user", question)], tools=TOOLS, system=prompt("assistant"), steps=steps
        )
        step: Step | None = None
        async for piece in provider.step(request, spec):
            if isinstance(piece, Step):
                step = piece
            else:
                yield piece
        text = step.text if step else ""
        if step is None or not step.calls or round_ == MAX_STEPS - 1:
            break
        last = round_ == MAX_STEPS - 2
        results = []
        for call in step.calls:
            label = shelf.label(call)
            yield Using(done, label)
            outcome = await shelf.run(call)
            yield Used(done, label, outcome.result, outcome.error, readable(outcome.content))
            done += 1
            note = "\n\nThat was the last look-up allowed. Answer now from what you have." if last else ""
            results.append(ToolResult(call.id, outcome.content + note, outcome.error))
        steps.append((step, results))
    yield Done(shelf.clean(text), str(spec.ref))

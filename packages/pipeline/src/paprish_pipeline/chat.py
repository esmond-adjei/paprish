"""Questions about a paper: the prompt, and citations copied from the document by code."""

import re
from collections.abc import AsyncIterator

from papergraph import ChatCitation, ChatFigure, DocModel
from paprish_llm import ChatRequest, ChatTurn, ModelSelector, Stage, Thought
from paprish_pipeline import library
from paprish_pipeline.extract.render import render_document, render_figures
from paprish_pipeline.prompts import prompt

CITE = re.compile(r"\[(s\d{4})\]")
MARKER = re.compile(r"\s*\[(s\d{4})\]")
FIG = re.compile(r"\s*\[(fig[0-9a-z_-]+)\]", re.I)
BEYOND = "Beyond the paper:"
HISTORY = 8


def citations(answer: str, doc: DocModel) -> list[ChatCitation]:
    """Every sentence the answer cites that exists in the paper, in order of first mention."""
    by_id = {s.id: s for s in doc.sentences}
    out: dict[str, ChatCitation] = {}
    for sid in CITE.findall(answer):
        s = by_id.get(sid)
        if s and sid not in out:
            out[sid] = ChatCitation(sentence_id=sid, quote=s.text, page=s.page, bboxes=list(s.bboxes))
    return list(out.values())


def figures(answer: str, doc: DocModel) -> list[ChatFigure]:
    """Every figure the answer points to that exists in the paper, in order of first mention."""
    by_id = {f.id.lower(): f for f in doc.figures}
    out: dict[str, ChatFigure] = {}
    for fid in FIG.findall(answer):
        f = by_id.get(fid.lower())
        if f and f.id not in out:
            out[f.id] = ChatFigure(
                id=f.id, label=f.label, kind=f.kind, caption=f.caption, page=f.page, bboxes=list(f.bboxes)
            )
    return list(out.values())


CARDS, STUDY = "[[cards", "[[study"
CARDS_USUAL, CARDS_MOST = 3, 10
LONGEST_STUDY = 60
_WANTED = re.compile(r"\[\[cards\s*(\d*)\s*:\s*(?:what to ask about\s*)?([^\n]+)", re.I)
_STUDY = re.compile(r"\s*\[\[study\s*:\s*([^\n]*)", re.I)


def shown_until(text: str) -> int:
    """Where a line meant for the app starts, or may be starting, in an answer still being written."""
    low = text.lower()
    for found in re.finditer(r"\[", low):
        rest = low[found.start() :][: len(CARDS)]
        if CARDS.startswith(rest) or STUDY.startswith(rest):
            return found.start()
    return len(text)


def studied(answer: str) -> tuple[str, str | None]:
    """The answer without its last line for the app, and what that line says is worth remembering."""
    found = _STUDY.search(answer)
    if not found:
        return answer, None
    about = MARKER.sub("", found[1]).replace("]", "").strip(" .")
    return answer[: found.start()], about if 0 < len(about) <= LONGEST_STUDY else None


def study_line(about: str) -> str:
    return f"{STUDY}: {about}]]"


def quiz_request(about: str) -> str:
    """What the reader asks by taking up an offer; the web app sends the same words."""
    return f"Quiz me on {about}"


def cards_wanted(answer: str) -> tuple[str, int] | None:
    """What to ask about and how many, when the model passed on a request for cards instead of answering."""
    found = _WANTED.search(answer)
    if not found or not (about := found[2].strip().removesuffix("]]").strip()):
        return None
    return about, min(CARDS_MOST, max(1, int(found[1] or CARDS_USUAL)))


def cards_line(about: str, count: int) -> str:
    return f"{CARDS} {count}: {' '.join(about.split())}]]"


LIKELY = 3


def likely(doc: DocModel, question: str) -> list[ChatCitation]:
    """The paper's sentences most likely to hold the answer, by keyword match, to show while the model reads."""
    paper = library.Paper(id="", title=doc.title or "", doc=doc)
    return [
        ChatCitation(sentence_id=s.id, quote=s.text, page=s.page, bboxes=list(s.bboxes))
        for s in (doc.sentences[i] for _, _, i in library.rank([paper], question, LIKELY))
    ]


def clean(answer: str, doc: DocModel) -> str:
    """Drops markers for ids not in the paper, and all markers in the background paragraph, which is not the paper."""
    known = {s.id for s in doc.sentences}
    figs = {f.id for f in doc.figures}
    paper, beyond, background = answer.partition(BEYOND)
    paper = MARKER.sub(lambda m: m.group(0) if m.group(1) in known else "", paper)
    paper = FIG.sub(lambda m: m.group(0) if m.group(1) in figs else "", paper)
    background = FIG.sub("", MARKER.sub("", background))
    return (paper + beyond + background).strip()


def question_with_context(question: str, kind: str | None, text: str | None) -> str:
    if kind == "picture":
        where = f" ({text.strip()})" if text else ""
        return (
            f"The reader asks about the attached picture, cut from the paper{where}. If it shows an equation, "
            f"say what it computes, then what each symbol means, using the paper's own definitions.\n\n{question}"
        )
    if not text:
        return question
    what = "map topic they are looking at" if kind == "topic" else "passage they selected"
    return f'The reader asks about this {what}:\n"""\n{text.strip()}\n"""\n\n{question}'


def dictated(question: str) -> str:
    """The question as the model reads it when it was spoken: speech recognition mishears technical terms."""
    return f"{prompt('dictated').strip()}\n\n{question}"


NOTES_LIMIT = 12_000


def with_notes(document: str, notes: str) -> str:
    """The paper, then the reader's own notes on it, marked as theirs so they are never cited as the paper."""
    if not notes.strip():
        return document
    head = "THE READER'S OWN NOTES ON THIS PAPER (theirs, not the paper's; they have no sentence ids):"
    return f'{document}\n\n{head}\n"""\n{notes.strip()[:NOTES_LIMIT]}\n"""\n'


def ask(
    doc: DocModel,
    history: list[ChatTurn],
    question: str,
    selector: ModelSelector,
    image: str | None = None,
    notes: str = "",
) -> tuple[str, AsyncIterator[str | Thought]]:
    """The model that will answer, and its answer as it is written."""
    provider, spec = selector.for_stage(Stage.CHAT)
    system = prompt("chat")
    turns = [*history[-HISTORY:], ChatTurn("user", question, (image,) if image else ())]
    document = render_document(doc) + render_figures(doc)
    request = ChatRequest(turns=turns, document=with_notes(document, notes), system=system)
    return str(spec.ref), provider.chat(request, spec)


_SURVEY = re.compile(r"\b(?:survey|review|overview|tutorial)\b", re.I)
_RESULTS = re.compile(r"experiment|result|evaluat|benchmark|empirical|ablation", re.I)
_LIMITS = re.compile(r"limitation|discussion|future work|threats|open (?:problem|question)", re.I)
_COMPARED = re.compile(r"related work|background|prior work|baseline", re.I)


def suggest(doc: DocModel) -> list[str]:
    """Three first questions that suit any paper, chosen by the parts this one has; no model needed."""
    heads = " ".join(s.title for s in doc.sections)
    if _SURVEY.search(doc.title or "") and not _RESULTS.search(heads):
        return [
            "What problem does this survey cover, and why now?",
            "How does it group the field?",
            "What does it say is still open?",
        ]
    third = (
        "What are the headline results, in numbers?"
        if _RESULTS.search(heads)
        else "What are its limitations?"
        if _LIMITS.search(heads)
        else "What does it do better than earlier work?"
        if _COMPARED.search(heads)
        else "Which terms do I need to follow it?"
    )
    return ["What problem does this paper solve, and why?", "How does the method work, step by step?", third]

"""Questions about a paper: the prompt, and citations copied from the document by code."""

import re
from collections.abc import AsyncIterator
from typing import Any

from papergraph import ChatCitation, DocModel
from paprish_llm import ChatRequest, ChatTurn, ModelSelector, Stage, Thought
from paprish_pipeline import library
from paprish_pipeline.extract.render import render_document
from paprish_pipeline.prompts import prompt

CITE = re.compile(r"\[(s\d{4})\]")
MARKER = re.compile(r"\s*\[(s\d{4})\]")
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
    paper, beyond, background = answer.partition(BEYOND)
    paper = MARKER.sub(lambda m: m.group(0) if m.group(1) in known else "", paper)
    return (paper + beyond + MARKER.sub("", background)).strip()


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
    request = ChatRequest(turns=turns, document=with_notes(render_document(doc), notes), system=system)
    return str(spec.ref), provider.chat(request, spec)


SUGGESTIONS = 3
LONGEST_SUGGESTION = 90
BULLET = re.compile(r"^\s*(?:[-*•]|\d+[.)])\s*")


def outline(doc: DocModel, graph: dict[str, Any] | None) -> str:
    """A short sketch of the paper: enough to ask good first questions, cheap enough to send on opening it."""
    lines = [f"Title: {doc.title or 'unknown'}"]
    abstract = next((s for s in doc.sections if "abstract" in s.title.lower()), None)
    ids = set(abstract.sentence_ids) if abstract else {s.id for s in doc.sentences[:10]}
    lines.append("Opening: " + " ".join(s.text for s in doc.sentences if s.id in ids))
    heads = [s.title for s in doc.sections if s.level == 1 and "abstract" not in s.title.lower()]
    if heads:
        lines.append("Sections: " + "; ".join(heads[:20]))
    nodes = [n for n in (graph or {}).get("nodes", []) if n.get("label")]
    if nodes:
        top = sorted(nodes, key=lambda n: -float(n.get("importance") or 0))[:30]
        lines.append("Map topics:\n" + "\n".join(f"- ({n.get('type')}) {n['label']}" for n in top))
    return "\n\n".join(lines)


async def suggest(doc: DocModel, graph: dict[str, Any] | None, selector: ModelSelector) -> list[str]:
    """A few first questions a newcomer would ask about this particular paper."""
    # Asked as a chat, so an agent that only converses can write them too.
    provider, spec = selector.for_stage(Stage.CHAT)
    request = ChatRequest(turns=[ChatTurn("user", prompt("suggest"))], document=outline(doc, graph))
    written = "".join([p async for p in provider.chat(request, spec) if isinstance(p, str)])
    found = (" ".join(BULLET.sub("", line).split()) for line in written.splitlines())
    return [q for q in found if q.endswith("?") and 8 <= len(q) <= LONGEST_SUGGESTION][:SUGGESTIONS]

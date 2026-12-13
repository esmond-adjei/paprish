"""Questions about a paper: the prompt, and citations copied from the document by code."""

import re
from collections.abc import AsyncIterator

from papergraph import ChatCitation, DocModel
from paprish_llm import ChatRequest, ChatTurn, ModelSelector, Stage, Thought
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


def ask(
    doc: DocModel, history: list[ChatTurn], question: str, selector: ModelSelector, image: str | None = None
) -> tuple[str, AsyncIterator[str | Thought]]:
    """The model that will answer, and its answer as it is written."""
    provider, spec = selector.for_stage(Stage.CHAT)
    system = prompt("chat")
    turns = [*history[-HISTORY:], ChatTurn("user", question, (image,) if image else ())]
    request = ChatRequest(turns=turns, document=render_document(doc), system=system)
    return str(spec.ref), provider.chat(request, spec)

"""Key terms of a paper with their meanings, for the reader's underlines."""

import re

from papergraph import DocModel, Glossary, Term
from paprish_llm import ModelSelector, Stage, StructuredRequest
from paprish_pipeline.extract.anchor import normalize
from paprish_pipeline.extract.models import TermsOut
from paprish_pipeline.extract.render import render_document
from paprish_pipeline.prompts import prompt

MAX_WORDS = 6


def clean_terms(found: TermsOut, doc: DocModel) -> list[Term]:
    """Keeps only terms printed in the paper, each spelling once."""
    text = normalize(" ".join(s.text for s in doc.sentences))
    ids = {s.id for s in doc.sentences}
    taken: set[str] = set()
    out: list[Term] = []
    for t in found.terms:
        forms = []
        for raw in [t.term, *t.forms]:
            form = " ".join(raw.split())
            key = normalize(form)
            if len(key) < 2 or len(key.split()) > MAX_WORDS or key in taken:
                continue
            if re.search(rf"(?<!\w){re.escape(key)}(?:e?s)?(?!\w)", text):
                taken.add(key)
                forms.append(form)
        if not forms or not t.meaning.strip():
            continue
        sid = (t.sentence_id or "").strip().strip("[]")
        out.append(
            Term(
                term=" ".join(t.term.split()),
                forms=forms,
                meaning=t.meaning.strip(),
                sentence_id=sid if sid in ids else None,
            )
        )
    return out


async def extract_terms(doc: DocModel, selector: ModelSelector, known: Glossary | None = None) -> Glossary:
    """The model's terms, after the ones `known` already has, which it is told to skip."""
    instructions = prompt("terms")
    if known and known.terms:
        listed = "; ".join(t.term for t in known.terms)
        instructions += f"\n\nThe paper's own definitions already cover these, so leave them out: {listed}."
    provider, spec = selector.for_stage(Stage.TERMS)
    result = await provider.structured(
        StructuredRequest(
            instructions=instructions, output=TermsOut, document=render_document(doc), system=prompt("system")
        ),
        spec,
    )
    found = clean_terms(result.output, doc)
    if not known or not known.terms:
        return Glossary(terms=found, model=result.served_by)
    taken = {normalize(f) for t in known.terms for f in t.forms}
    extra = [t for t in found if not any(normalize(f) in taken for f in t.forms)]
    return Glossary(terms=[*known.terms, *extra], model=f"{known.model} + {result.served_by}")

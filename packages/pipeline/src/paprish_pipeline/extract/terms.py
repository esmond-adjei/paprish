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


async def extract_terms(doc: DocModel, selector: ModelSelector) -> Glossary:
    provider, spec = selector.for_stage(Stage.TERMS)
    result = await provider.structured(
        StructuredRequest(
            instructions=prompt("terms"), output=TermsOut, document=render_document(doc), system=prompt("system")
        ),
        spec,
    )
    return Glossary(terms=clean_terms(result.output, doc), model=result.served_by)

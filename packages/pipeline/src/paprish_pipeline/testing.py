"""Hand-written inputs and a fake model for tests; no text from a real paper."""

from typing import Any

from pydantic import BaseModel

from papergraph import DocModel, PageInfo
from paprish_llm import LLMResult, ModelSelector, Provider, Stage, StageSpec, StructuredRequest
from paprish_pipeline.tei import tei_to_docmodel

TEI = b"""<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
 <teiHeader><fileDesc><titleStmt><title>Small Paper</title></titleStmt>
  <sourceDesc><biblStruct><analytic><author><persName><forename>Ada</forename><surname>Lovelace</surname></persName>
  </author></analytic></biblStruct></sourceDesc></fileDesc>
  <profileDesc><abstract><div><p><s coords="1,10,20,100,10">We present a small sorting method.</s></p></div>
  </abstract></profileDesc></teiHeader>
 <text><body>
  <div><head n="1" coords="1,10,50,60,12">Introduction</head><p>
   <s coords="1,10,70,200,10;1,10,82,90,10">Sorting is slow in practice
     <ref type="bibr" target="#b0" coords="1,80,82,12,10">[1,</ref>
     <ref type="bibr" target="#b9" coords="1,94,82,12,10">9]</ref>.</s>
   <s coords="1,10,94,200,10">How can sorting be made faster?</s></p></div>
  <div><p><s coords="2,10,20,200,10">This paragraph continues the introduction.</s></p></div>
  <div><head n="2.1" coords="2,10,40,60,12">Results</head><p>
   <s coords="2,10,60,200,10">Our method sorts 40K items in 2.5 seconds.</s>
   <s coords="2,10,72,200,10">It needs twice the memory of the baseline.</s></p></div>
  <figure xml:id="fig_0" coords="2,10,100,200,80"><head>SortedFigure 1 :</head>
   <figDesc><div><p><s coords="2,10,185,200,10">Time against input size.</s></p></div></figDesc></figure>
 </body><back><div><listBibl>
  <biblStruct xml:id="b0" coords="2,10,220,200,10"><analytic><title>Fast sorts</title>
   <author><persName><forename>Grace</forename><surname>Hopper</surname></persName></author></analytic>
   <monogr><title>Journal of Sorting</title><imprint><date when="1952-05"/></imprint></monogr>
   <idno type="arXiv">arXiv:1234.56789</idno></biblStruct>
 </listBibl></div></back></text>
</TEI>"""

PAGES = [PageInfo(n=1, width=612, height=792), PageInfo(n=2, width=612, height=792)]


def small_doc() -> DocModel:
    return tei_to_docmodel(TEI, PAGES)


def make_pdf(lines: list[str], title: str = "Tiny") -> bytes:
    text = " T* ".join(f"({line}) Tj" for line in lines)
    stream = f"BT /F1 12 Tf 14 TL 72 700 Td {text} ET".encode()
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R"
        b" /Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length %d >>\nstream\n%s\nendstream" % (len(stream), stream),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        f"<< /Title ({title}) /Author (Ada Lovelace and Grace Hopper) >>".encode(),
    ]
    out, offsets = b"%PDF-1.4\n", []
    for i, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (i, body)
    xref = len(out)
    out += b"xref\n0 7\n0000000000 65535 f \n" + b"".join(b"%010d 00000 n \n" % o for o in offsets)
    return out + b"trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n%d\n%%%%EOF\n" % xref


class FakeSelector(ModelSelector):
    """Answers each stage from a dict keyed by output model name; an exception is raised instead."""

    def __init__(self, answers: dict[str, Any]) -> None:
        super().__init__()
        self.answers = answers
        self.name = "fake"

    def for_stage(self, stage: Stage, override: str | None = None) -> tuple[Provider, StageSpec]:
        return self, self.spec(stage, override)

    async def structured[T: BaseModel](self, request: StructuredRequest[T], spec: StageSpec) -> LLMResult[T]:
        answer = self.answers[request.output.__name__]
        if isinstance(answer, Exception):
            raise answer
        return LLMResult(output=request.output.model_validate(answer), served_by="fake")


def small_paper_answers() -> dict[str, Any]:
    result = {
        "type": "result",
        "label": "Sorts 40,000 items in 2.5 s",
        "summary": "Measured on one machine.",
        "sentence_ids": ["s0005"],
        "importance": 0.9,
        "metrics": [{"name": "items", "value": 40000}, {"name": "time", "value": 2.5, "unit": "s"}],
    }
    limit = {
        "type": "limitation",
        "label": "Uses twice the memory",
        "summary": "A cost.",
        "sentence_ids": ["[s0006]", "s9999"],
        "importance": 0.6,
    }
    terms = [
        {"term": "Sorting", "forms": ["sorting"], "meaning": "Putting items in order.", "sentence_id": "[s0002]"},
        {"term": "Quicksort", "forms": ["quicksort"], "meaning": "Not in this paper."},
    ]
    return {
        "TermsOut": {"terms": terms},
        "SectionOut": {"candidates": [result, limit, result | {"label": "Sorts quickly, again"}]},
        "SynthesisOut": {
            "gist": {"label": "A faster sort", "summary": "It sorts.", "sentence_ids": ["s0001"]},
            "question": {"label": "How to sort faster?", "summary": "Speed.", "sentence_ids": ["s0003"]},
            "branches": {
                "claims": "Claims",
                "method": "Method",
                "results": "Results",
                "limitations": "Limits",
                "definitions": "Terms",
            },
            "placements": [
                {"id": "c1", "parent": "results", "importance": 0.9},
                {"id": "c02", "parent": "limitations", "importance": 0.6},
            ],
            "merges": [{"keep": "c01", "drop": ["c03"]}],
            "relations": [{"source": "c03", "target": "c02", "type": "mitigates", "rationale": "Speed pays."}],
        },
        "ReferencesOut": {"references": [{"bib_id": "b0", "role": "builds_on", "theme": "Sorting", "importance": 0.7}]},
        "VerifyOut": {"items": [{"id": "r2", "support": 0.95}, {"id": "l2", "support": 0.2, "note": "Not stated"}]},
    }

"""Hand-written inputs and a fake model for tests; no text from a real paper."""

import asyncio
import io
import json
import re
import sqlite3
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import httpx2
import pypdfium2 as pdfium
from pydantic import BaseModel

from papergraph import DocModel, PageInfo
from paprish_llm import (
    ChatRequest,
    LLMError,
    LLMResult,
    ModelSelector,
    Provider,
    Stage,
    StageSpec,
    Step,
    StructuredRequest,
    Thought,
    ToolCall,
    ToolRequest,
    ToolsUnsupportedError,
)
from paprish_pipeline.parse.tei import tei_to_docmodel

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


def text_doc(sections: list[tuple[str, list[str]]], bibliography: list[dict[str, Any]] | None = None) -> DocModel:
    """A document from (heading, sentences) pairs, where '3.1 Title' sets the level; '[n]' cites b<n-1>."""
    sentences: list[dict[str, Any]] = []
    citations: list[dict[str, Any]] = []
    heads = []
    for k, (heading, texts) in enumerate(sections):
        n, _, rest = heading.partition(" ")
        numbered = n[:1].isdigit()
        title = rest if numbered else heading
        ids = []
        for text in texts:
            sid = f"s{len(sentences) + 1:04d}"
            cited = []
            for m in re.finditer(r"\[([\d, ]+)\]", text):
                for x in m.group(1).split(","):
                    cited.append(f"b{int(x) - 1}")
                    citations.append({"bib_id": cited[-1], "text": m.group(0), "sentence_id": sid})
            sentences.append(
                {"id": sid, "text": text, "page": 1, "section": title, "section_id": f"h{k}", "bib_ids": cited}
            )
            ids.append(sid)
        level = n.count(".") + 1 if numbered else 1
        heads.append({"id": f"h{k}", "title": title, "level": level, "page": 1, "sentence_ids": ids})
    base = small_doc().model_dump()
    base.update(sentences=sentences, sections=heads, bibliography=bibliography or [], citations=citations, figures=[])
    return DocModel.model_validate(base)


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


def make_pages(pages: list[list[str]]) -> bytes:
    """Like make_pdf, with one page for each list of lines."""
    whole = pdfium.PdfDocument.new()
    for lines in pages:
        whole.import_pages(pdfium.PdfDocument(make_pdf(lines)))
    out = io.BytesIO()
    whole.save(out)
    return out.getvalue()


class FakeSelector(ModelSelector):
    """Answers each stage from a dict keyed by output model name, or a function of the request; raises exceptions."""

    def __init__(self, answers: dict[str, Any]) -> None:
        super().__init__()
        self.answers = answers
        self.name = "fake"

    def for_stage(self, stage: Stage, override: str | None = None) -> tuple[Provider, StageSpec]:
        return self, self.spec(stage, override)

    async def structured[T: BaseModel](self, request: StructuredRequest[T], spec: StageSpec) -> LLMResult[T]:
        answer = self.answers[request.output.__name__]
        if callable(answer):
            answer = answer(request)
        if isinstance(answer, Exception):
            raise answer
        return LLMResult(output=request.output.model_validate(answer), served_by="fake")

    async def embed(self, texts: list[str]) -> list[list[float]]:
        """answers["embed"] maps texts to vectors; without it there are no embeddings, as with no server."""
        make = self.answers.get("embed")
        if make is None:
            raise LLMError("No embedding model in tests")
        rows: list[list[float]] = make(texts)
        return rows

    async def chat(self, request: ChatRequest, spec: StageSpec) -> AsyncIterator[str | Thought]:
        """Streams answers["chat_thinking"], then answers["chat"], "chat_delay" s apart; records each request."""
        self.answers.setdefault("chat_requests", []).append(request)
        answer = self.answers["chat"]
        if isinstance(answer, Exception):
            raise answer
        delay = self.answers.get("chat_delay", 0)
        thinking = self.answers.get("chat_thinking", "")
        for i in range(0, len(thinking), 7):
            await asyncio.sleep(delay)
            yield Thought(thinking[i : i + 7])
        for i in range(0, len(answer), 7):
            await asyncio.sleep(delay)
            yield answer[i : i + 7]

    async def step(self, request: ToolRequest, spec: StageSpec) -> AsyncIterator[str | Thought | Step]:
        """Plays answers["steps"] in turn, each (text, [(tool, arguments)]); without it, takes no tools."""
        script = self.answers.get("steps")
        if script is None:
            raise ToolsUnsupportedError("The fake model takes no tools")
        requests = self.answers.setdefault("step_requests", [])
        requests.append(request)
        text, calls = script[len(requests) - 1]
        if text:
            yield text
        made = tuple(ToolCall(f"call{len(requests)}_{i}", name, args) for i, (name, args) in enumerate(calls))
        yield Step(text, made, replay={"role": "assistant", "content": text})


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


_ZOTERO_SCHEMA = """
create table items (itemID integer primary key, itemTypeID int, dateAdded text, libraryID int, key text);
create table itemTypes (itemTypeID integer primary key, typeName text);
create table fields (fieldID integer primary key, fieldName text);
create table itemData (itemID int, fieldID int, valueID int);
create table itemDataValues (valueID integer primary key, value text);
create table creators (creatorID integer primary key, firstName text, lastName text);
create table creatorTypes (creatorTypeID integer primary key, creatorType text);
create table itemCreators (itemID int, creatorID int, creatorTypeID int, orderIndex int);
create table collections (collectionID integer primary key, collectionName text, parentCollectionID int,
                          libraryID int, key text);
create table collectionItems (collectionID int, itemID int);
create table itemAttachments (itemID int, parentItemID int, linkMode int, contentType text, path text);
create table itemAnnotations (itemID int, parentItemID int, type int, text text, comment text, color text,
                              sortIndex text, position text);
create table tags (tagID integer primary key, name text);
create table itemTags (itemID int, tagID int);
create table deletedItems (itemID int);
insert into itemTypes values (1, 'journalArticle'), (2, 'attachment'), (3, 'annotation'), (4, 'note');
insert into fields values (1, 'title'), (2, 'date'), (3, 'publicationTitle'), (4, 'url'), (5, 'DOI'),
  (6, 'abstractNote');
insert into creatorTypes values (1, 'author'), (2, 'editor');
"""


def make_zotero(folder: Path, papers: list[dict[str, Any]]) -> Path:
    """A minimal Zotero data folder from paper dicts: metadata, collection, pdf, annotations, trashed."""
    folder.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(folder / "zotero.sqlite")
    conn.executescript(_ZOTERO_SCHEMA)
    next_id = iter(range(1, 10_000))
    collections: dict[str, int] = {}
    for n, p in enumerate(papers):
        item = next(next_id)
        conn.execute("insert into items values (?, 1, ?, 1, ?)", (item, f"2026-01-{n + 1:02d}", f"ITEM{n:04d}"))
        for field_id, key in ((1, "title"), (2, "date"), (3, "venue"), (4, "url"), (5, "doi"), (6, "abstract")):
            if p.get(key):
                value_id = next(next_id)
                conn.execute("insert into itemDataValues values (?, ?)", (value_id, p[key]))
                conn.execute("insert into itemData values (?, ?, ?)", (item, field_id, value_id))
        for order, name in enumerate(p.get("authors", [])):
            first, _, last = name.rpartition(" ")
            creator = next(next_id)
            conn.execute("insert into creators values (?, ?, ?)", (creator, first, last))
            conn.execute("insert into itemCreators values (?, ?, 1, ?)", (item, creator, order))
        for tag in p.get("tags", []):
            tag_id = next(next_id)
            conn.execute("insert into tags values (?, ?)", (tag_id, tag))
            conn.execute("insert into itemTags values (?, ?)", (item, tag_id))
        if name := p.get("collection"):
            if name not in collections:
                collections[name] = next(next_id)
                conn.execute(
                    "insert into collections values (?, ?, null, 1, ?)",
                    (collections[name], name, f"COL{len(collections)}"),
                )
            conn.execute("insert into collectionItems values (?, ?)", (collections[name], item))
        if p.get("trashed"):
            conn.execute("insert into deletedItems values (?)", (item,))
        if pdf := p.get("pdf"):
            att = next(next_id)
            key = f"ATT{n:05d}"
            conn.execute("insert into items values (?, 2, ?, 1, ?)", (att, f"2026-02-{n + 1:02d}", key))
            conn.execute(
                "insert into itemAttachments values (?, ?, 0, 'application/pdf', ?)", (att, item, "storage:paper.pdf")
            )
            (folder / "storage" / key).mkdir(parents=True)
            (folder / "storage" / key / "paper.pdf").write_bytes(pdf)
            for a in p.get("annotations", []):
                ann = next(next_id)
                conn.execute("insert into items values (?, 3, '', 1, ?)", (ann, f"ANN{ann}"))
                conn.execute(
                    "insert into itemAnnotations values (?, ?, ?, ?, ?, ?, ?, ?)",
                    (
                        ann,
                        att,
                        a.get("type", 1),
                        a.get("text", ""),
                        a.get("comment", ""),
                        a.get("color", "#ffd400"),
                        a.get("sort", "00000"),
                        json.dumps(a["position"]),
                    ),
                )
    conn.commit()
    conn.close()
    return folder


def zotero_org(
    key: str, items: list[dict[str, Any]], collections: list[dict[str, Any]], files: dict[str, bytes], version: int = 7
) -> tuple[httpx2.MockTransport, list[str]]:
    """A fake zotero.org for one user, 42, as the web API answers; also the paths it was asked for."""
    asked: list[str] = []

    def answer(request: httpx2.Request) -> httpx2.Response:
        asked.append(request.url.path)
        if request.headers.get("Zotero-API-Key") != key:
            return httpx2.Response(403)
        path = request.url.path
        if path == "/keys/current":
            return httpx2.Response(
                200, json={"userID": 42, "username": "grace", "access": {"user": {"library": True, "files": True}}}
            )
        start = int(request.url.params.get("start", 0))
        limit = int(request.url.params.get("limit", 100))
        listed = {"/users/42/collections": collections, "/users/42/items": items}
        if path in listed:
            rows = listed[path]
            return httpx2.Response(
                200,
                json=rows[start : start + limit],
                headers={"Total-Results": str(len(rows)), "Last-Modified-Version": str(version)},
            )
        if path.startswith("/users/42/items/") and path.endswith("/file"):
            data = files.get(path.split("/")[4])
            return httpx2.Response(200, content=data) if data else httpx2.Response(404)
        return httpx2.Response(404)

    return httpx2.MockTransport(answer), asked

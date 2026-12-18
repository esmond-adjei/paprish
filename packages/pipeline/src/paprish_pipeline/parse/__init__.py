"""PDF bytes to a DocModel: our layout reader or GROBID, and pypdfium2 when neither finds the text."""

import asyncio

import httpx2
import structlog
from lxml import etree

from papergraph import DocModel
from paprish_pipeline.parse.layout import Layout
from paprish_pipeline.parse.local import local_docmodel
from paprish_pipeline.parse.pdf import page_info, pdfium_docmodel
from paprish_pipeline.parse.tei import tei_to_docmodel

log = structlog.get_logger()

_COORDS = ["s", "head", "ref", "biblStruct", "figure", "formula"]


async def grobid_tei(pdf: bytes, grobid_url: str, client: httpx2.AsyncClient | None = None) -> bytes:
    data: dict[str, str | list[str]] = {
        "segmentSentences": "1",
        "consolidateHeader": "0",
        "consolidateCitations": "0",
        "includeRawCitations": "1",
        "teiCoordinates": _COORDS,
    }
    c = client or httpx2.AsyncClient(timeout=300)
    try:
        r = await c.post(
            f"{grobid_url.rstrip('/')}/api/processFulltextDocument",
            files={"input": ("paper.pdf", pdf, "application/pdf")},
            data=data,
        )
        r.raise_for_status()
        return r.content
    finally:
        if client is None:
            await c.aclose()


async def parse_pdf(
    pdf: bytes, grobid_url: str, layout: Layout | None = None, client: httpx2.AsyncClient | None = None
) -> DocModel:
    """Reads with `layout` when given, else GROBID."""
    if layout is not None:
        try:
            read = await asyncio.to_thread(local_docmodel, pdf, layout)
        # A PDF the reader cannot handle must still open, through GROBID.
        except Exception:
            log.warning("the layout reader failed, trying GROBID", exc_info=True)
        else:
            if read.sentences:
                return read
            log.warning("the layout reader found no text, trying GROBID")
    pages = await asyncio.to_thread(page_info, pdf)
    try:
        tei = await grobid_tei(pdf, grobid_url, client)
    except httpx2.HTTPError as exc:
        log.warning("grobid unavailable, falling back to pdfium", error=str(exc))
        return await asyncio.to_thread(pdfium_docmodel, pdf)
    try:
        doc = await asyncio.to_thread(tei_to_docmodel, tei, pages)
    except etree.XMLSyntaxError:
        doc = None
    if doc is None or not doc.sentences:
        log.warning("grobid found no text, falling back to pdfium")
        return await asyncio.to_thread(pdfium_docmodel, pdf)
    return doc

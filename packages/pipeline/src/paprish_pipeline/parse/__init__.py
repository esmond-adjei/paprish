"""PDF bytes to a DocModel: the layout reader, and plain pdfium text when it cannot read the PDF."""

import asyncio

import structlog

from papergraph import DocModel
from paprish_pipeline.parse.layout import Layout
from paprish_pipeline.parse.local import local_docmodel
from paprish_pipeline.parse.pdf import pdfium_docmodel

log = structlog.get_logger()


async def parse_pdf(pdf: bytes, layout: Layout | None) -> DocModel:
    """Reads with `layout`; without it, or when it finds no text, gives one section of plain text per page."""
    if layout is not None:
        try:
            doc = await asyncio.to_thread(local_docmodel, pdf, layout)
        # A PDF the reader cannot handle must still open.
        except Exception:
            log.warning("the layout reader failed, reading plain text", exc_info=True)
        else:
            if doc.sentences:
                return doc
            log.warning("the layout reader found no text, reading plain text")
    return await asyncio.to_thread(pdfium_docmodel, pdf)

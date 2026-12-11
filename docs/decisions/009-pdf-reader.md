# 009: Our own PDF reader on pdf.js

Date: 11 December 2026. Status: decided, not built yet.

Esmond wants the original PDF in a side view, with each source quote shown as an annotation, in a reader as good as Zotero's.

## Choice

Zotero's reader is AGPL, so embedding it would put Paprish under AGPL. Esmond chose to build a similar reader on pdf.js (`pdfjs-dist`, Apache 2.0).

## What it should do

- Library page: paste an arXiv link or drop a PDF, see progress, open a paper. Pasting a link opens the PDF at once while the map builds.
- Split view of map and PDF with a draggable divider, plus map-only and read-only layouts.
- Sidebar with highlights, page thumbnails and outline. Toolbar with page number, zoom, fit and find.
- Page themes: original, sepia and dark.
- Map highlights in their branch colour, with filters by branch.
- Selecting a topic scrolls the PDF to its quote; clicking a highlight selects its topic.
- Hovering a citation marker shows a card for the cited work.
- The reader's own highlights and notes, saved through the API.

The API already serves what this needs: `/pdf`, `/document` (sentences, sections, citations and references with boxes), `/graph` (quotes with boxes), `/annotations` and `/events`.

## Sources behind the design

- Citation cards reduce flipping to the reference list: [Semantic Reader](https://www.arxiv.org/pdf/2303.14334).
- Highlights by kind of point help skimming dense or unfamiliar papers: [Scim](https://arxiv.org/pdf/2205.04561).
- Colour filters, page themes and notes that link back to the page: [Zotero's reader](https://www.zotero.org/support/pdf_reader), [Zotero 7](https://www.zotero.org/blog/zotero-7/).

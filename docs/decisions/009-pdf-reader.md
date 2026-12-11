# 009: Our own PDF reader on pdf.js

Date: 11 December 2026. Status: built.

Esmond wants the original PDF in a side view, with each source quote shown as an annotation, in a reader as good as Zotero's.

## Choice

Zotero's reader is AGPL, so embedding it would put Paprish under AGPL. Esmond chose to build a similar reader on pdf.js (`pdfjs-dist`, Apache 2.0).

## Everything in the app

Esmond: a user has no terminal, so every feature they need must be in the interface. That covers adding papers, progress, stop, retry, rename, delete, new map versions, choosing the model and seeing which services are down. Two things follow:

- Errors say what happened and what comes next. When the server or database is away the app keeps trying by itself, and so does the API when Postgres starts late.
- API keys stay in the environment (SPEC 13). Settings lists a paid provider only when its key is set there, and says it costs money.

## How the reader works

- The pdf.js viewer draws the pages, the selectable text and find. Marks are our own layer between the page image and the text, so text can be selected across a highlight. Clicks are matched to marks by position.
- Map quotes use their branch hue, in highlighter shades kept apart from the map's own (`--hl-*` in `globals.css`), with one set for light and sepia pages and one for dark. Prior work is grey on the map and blue here, since grey does not read as a highlight. The open highlight is outlined in a stronger shade of its own colour. A unit test holds the contrast.
- Filters by branch, and "Main points only" (importance 0.7 and up), keep dense pages readable. The reader's own highlights are stronger, in the usual highlighter colours, with one note each, and can be saved as Markdown.
- Selecting a topic scrolls the PDF to its quote; clicking a highlight selects its topic. With the PDF alone, a click shows a small card that leads back to the map.
- Key terms get a dotted underline at their first use on each page, outside the reference list, with the meaning on hover. The model writes the meanings, so they are not quotes; code keeps only spellings printed in the paper and links the sentence that explains each one. Map builds find them too; otherwise the Terms tab finds them on request (see 010).
- Hovering a citation shows the cited work, with a button that adds it to the library when its arXiv id is known.
- Beside the PDF the map is narrow, so topic details dock at the bottom instead of on the right.
- Page colours are original, sepia and dark. The reading position, layout and divider are remembered in the browser.
- Progress is polled, not streamed, so it survives an API restart.
- The sample map and benchmark moved to `/demo`.

## Sources behind the design

- Citation cards reduce flipping to the reference list: [Semantic Reader](https://www.arxiv.org/pdf/2303.14334).
- Highlights by kind of point help skimming dense or unfamiliar papers: [Scim](https://arxiv.org/pdf/2205.04561).
- Colour filters, page themes and notes that link back to the page: [Zotero's reader](https://www.zotero.org/support/pdf_reader), [Zotero 7](https://www.zotero.org/blog/zotero-7/).

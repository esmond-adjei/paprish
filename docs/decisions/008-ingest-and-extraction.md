# 008: Ingest and extraction

Date: 11 December 2026. Status: decided. Covers the backend half of M3 and the first version of M4.

Esmond asked for the whole path to work: paste an arXiv link or drop a PDF, start reading at once, and let the map build behind it.

## Choices

- **pypdfium2, not PyMuPDF (changes SPEC 4 and 7).** PyMuPDF is AGPL, which would bind the whole project. pypdfium2 is Apache and BSD. PDFium is not thread-safe, so every use goes through one lock.
- **GROBID supplies the sentence boxes.** With `segmentSentences` and `teiCoordinates` it returns each sentence, heading, citation marker and reference with its position on the page. If GROBID is down or finds no text, pypdfium2 does a plainer parse: sentences with boxes, one section per page, no references.
- **One resumable job per paper.** Fetch, parse, extract and verify each store their output, so a restart continues from the last finished stage. A re-extraction that is interrupted keeps the previous map. The PDF can be opened as soon as it is downloaded.
- **Progress is per paper**, at `GET /papers/{id}/events`, not per job: the browser knows the paper, and the stream still works when no job is running.
- **The PDF is served directly**, not through a signed URL. There is one local user (decision 005).
- **No ORM and no migration tool.** `schema.sql` is idempotent and runs on every start. The tables are `papers`, `documents`, `graphs`, `annotations` and `view_states`.
- **The model never writes quotes.** It returns sentence ids and code copies the text. It is also not trusted with structure: the builder repairs cycles, unknown parents and missing placements, so a bad plan still gives a valid tree.
- **One extraction at a time.** The local model gains nothing from two papers at once.
- **The sample paper seeds itself** when its PDF is in `data/samples`. Its hand-built map gets highlight boxes by matching quotes to parsed sentences.

## Tests

Tests never call arXiv, GROBID or a model. They use a small hand-written TEI file and a fake model in `paprish_pipeline.testing`. The API tests create a throwaway database on the local Postgres and skip if it is not running.

## Known weakness

How many candidate points the local model places itself varies between runs: 8 in one run on the sample paper, 41 in another. The rest are filed under the branch that matches their type, so the tree is flatter than intended. The synthesis prompt is the place to fix this.

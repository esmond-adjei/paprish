# Note taking

Date: 15 December 2026. Status: approved by Esmond on 15 December 2026, with the decisions below.

Readers can already highlight in five colours and add a comment to a highlight. Each paper's highlights export to Markdown, and a chat answer can be kept as a note. All of it lives in one `annotations` table, shown on the PDF and in the sidebar's Highlights tab.

What's missing is somewhere to write: a notebook that grows while you read, pulls in highlights, links back to the page they came from, and leaves Paprish in formats other tools read.

## What the reader gets

1. **A notebook for each paper.**
   - Opens as a panel beside the map and the PDF. Like the other panels, it can be moved, resized or popped out into its own window.
   - Rich text: headings, lists, checklists, bold and italic, links, code, maths in `$…$` (KaTeX, as in the chat) and tables.
   - Markdown shortcuts as you type (`#`, `-`, `>`, `**`), plus a `/` menu for blocks.
   - Saves as you type, with no save button. Undo works across saves.
2. **Highlights flow into it.**
   - "Add to notes" on the selection bar highlights the text and adds it to the notebook as a quote, in one step.
   - A highlight can also be dragged from the sidebar into the notebook.
   - A quote shows its colour, its text and its page. Clicking it jumps to the passage in the PDF and flashes it, the way citations do.
   - A quote keeps its text if its highlight is deleted, and says the highlight is gone.
3. **Links to the map.** Typing `@` links a map topic. The topic gets a note badge on the map, and the link opens the topic.
4. **Pictures.**
   - A cut-out of part of a page (the existing picture tool) can be dropped into the notebook.
   - Images can also be pasted.
5. **Voice.**
   - The existing dictation button writes into the notebook.
   - Read-aloud reads a note back.
6. **Chat answers go into the notebook.** "Keep as note" on a chat answer adds it to the notebook, with its citations as quotes.
7. **Every note in one place.** A Notes view in the library lists every notebook and every highlight.
   - Filters: paper, colour and tag (`#tag` in the text).
   - Search covers notes, using the same word-and-meaning search as the library.
8. **Export.**
   - **Markdown** for one paper or the whole library, readable in Obsidian: highlights as quotes with page numbers and a link back to Paprish, then the notebook.
   - **An annotated PDF**: highlights and their comments written into the file as real PDF annotations, so they show in Zotero, Acrobat or Preview.
   - **JSON**, everything, for other tools.
   - **Copy as Markdown**, for any note.

Not in this plan:
- Writing highlights back to Zotero.
- Sharing notes with other people, and editing them together.
- Handwriting.

## How it works

### Data

The existing annotations stay the anchor layer, unchanged: highlights, comments and links to topics.

A new `notes` table holds the notebooks:

| Column | Holds |
|---|---|
| `id` | |
| `paper_id` | Null for a library note that belongs to no paper |
| `title` | |
| `doc` | The editor's document as JSON; the source of truth |
| `text` | Plain Markdown derived from `doc` on every save, used by search, export and the chat |
| `version` | An integer the server bumps on each save |
| `created_at`, `updated_at` | |

Other parts:
- **Quotes** are a block in the document that holds the annotation's id, plus a copy of its text, page and colour. A notebook therefore still reads correctly with no annotations, and the exports need no joins.
- **Topic links** hold the topic's id and a copy of its label.
- **Pictures** are files under `data/notes/<note id>/`, served by the API like page images. The document holds only their path.
- **Search:**
  - A note's `text` is split into passages and added to the library's BM25 index and to the embeddings (qwen3-embedding:8b, as for sentences).
  - Results point at the note and the place in it.

### API

| Route | Does |
|---|---|
| `GET /notes?paper_id=` | Lists notes |
| `POST /notes` | Creates a note |
| `GET /notes/{id}` | Reads one |
| `PATCH /notes/{id}` | Saves `doc` with the `version` it was based on. Returns 409 with the current note if someone saved in between, such as a second window. The page then reloads the note and says so; it never overwrites silently. |
| `DELETE /notes/{id}` | Moves the note to the bin, which exists already |
| `POST /notes/{id}/images` | Uploads a picture |
| `GET /notes/{id}/export?format=md` | Exports one note |
| `GET /papers/{id}/export?format=md\|pdf\|json` | Exports a paper's notes and highlights |
| `GET /library/export?format=md\|json` | Exports the whole library, as a zip |

The models go in `packages/schema` like every other record, and the web types are generated from them as now.

### Editor

**Tiptap 3**, which is ProseMirror with a headless React layer, styled with Paprish's own tokens.
- **Why it fits:** it's MIT-licensed, works with React 19, and has an official Markdown extension for the derived text and for pasting Markdown. Custom blocks (quotes, topic links, pictures) are plain node types.
- **Paid extensions avoided:** Tiptap's Pro extensions, such as comments and AI, aren't used.

Alternatives weighed:
- **BlockNote:** Notion-like blocks and drag handles out of the box, but its look is harder to fit to Paprish and it adds more weight.
- **Lexical:** fine, but its Markdown support and custom-block story are thinner.
- **A plain Markdown box:** not rich enough for quotes that link back to the page.

Versions and the Markdown extension get checked against their releases when building starts, and any change is recorded as a decision.

### Annotated PDF export

**pdf-lib**, in the browser or the API.
- Draws each highlight as a PDF `Highlight` annotation over its boxes, in its colour, with its comment as the popup text.
- The original file is never changed; the export is a copy.

### Where the code goes

| Part | Place |
|---|---|
| Web feature | `features/notes/` (editor, its blocks, the panel, the library view, exports) |
| Dock panel | `"notes"`, next to map, PDF and chat |
| Selection bar and sidebar | Gain "Add to notes" and dragging |
| API | `apps/api/src/paprish_api/notes/` (`router.py`, `store.py`, `export.py`) |
| Schema | `api.py` (`Note`, `NoteIn`, `NotePatch`, `NoteExport`) |
| Decision record | 032, for the editor and the document format |

## Decisions (15 December)

- **Notebooks:** one notebook per paper, plus free library notes.
- **Writing:** blocks, like Notion: Markdown shortcuts, a `/` menu and drag handles.
- **Export:** the annotated PDF matters most after Markdown per paper. The whole-library Markdown zip and JSON move to the last stage. Writing back to Zotero stays out.
- **Panel:** the notes panel opens as a third column.

## As built (stage 1, 15 December)

Where the build differs from the plan above, and why:
- **Routes:** a paper's notebook is `GET`, `PUT` and `DELETE /papers/{id}/notebook`, since a paper has exactly one. The general `/notes` routes wait for library notes. A stale save gets 409 with a message; the page then reads the notebook again, says so, and drops its own unsaved edit.
- **Models:** `Note` and `NoteSave`, not `NoteIn` and `NotePatch`, because one `PUT` both makes and saves.
- **Editor:** Tiptap 3.35.2, with `@tiptap/markdown` for the derived text. Maths is typed as `$x$` (as in the chat) or `$$$x$$$` for a block, and clicking it shows its source again.
- **Drag handles left out for now:** Tiptap's drag handle needs its collaboration packages and Yjs. Quotes are dragged as blocks already; a light handle of our own can come later.
- **Quotes** also keep the highlight's boxes, so one still opens its passage after its highlight is deleted.
- **Downloads,** from one menu in the notes panel (asked for on 15 December):
  - **Highlights and notes (Markdown):** stage 1's export.
  - **Paper with my highlights (PDF):** the stage 2 annotated PDF, built early. pdf-lib, loaded only when asked for, adds a `Highlight` annotation per highlight, with quad points, its colour, its comment as the note, and an appearance stream so every viewer draws it.
  - **Notes as PDF:** a copy of the notebook as drawn, maths and tables included, printed through the browser's own "Save as PDF". A PDF built by hand would lose the maths.
- **Code:** each paper's highlights live in `stores/annotations.ts`, shared by the PDF and the notebook. Quotes sent from the PDF wait in `stores/noteInbox.ts` until the notes panel opens.

## As built (stage 2, 15 December)

- **Notes view:** a "Notes" entry under All papers in the library's sidebar. It is not a folder, so papers can't be dropped on it.
  - It lists each paper with notes, most recently touched first: the notebook as rendered Markdown, then its highlights.
  - Filters: paper, highlight colour, and `#tags` found in notebooks and comments. A `#` that starts a word is a tag, so a Markdown heading is not one.
  - A paper's title opens it on its notes (`/p/{id}?show=notes`); a highlight opens the PDF at its passage.
  - Its data comes from two new routes, `GET /notes` (every paper's notebook) and `GET /annotations` (every highlight).
- **Search** is `GET /notes/search?q=`, which returns `NoteHit`s.
  - Its passages are each highlight (quote and comment), and each top-level block of a notebook, so a hit names the block for the editor to show.
  - BM25 over the passages is fused with nearest-in-meaning by reciprocal rank, as in the library chat. The BM25 maths is shared with it as `paprish_pipeline.library.bm25`.
  - Short passages make near-misses score close to real matches. So a hit by meaning must come within 0.15 of the best one, and a hit by words must match half the query's words. Meaning wins ties, and plain substring matches keep find-as-you-type working on part of a word.
  - In the Notes view, typing filters at once. A quarter-second later the ranked hits replace that list, grouped by paper in the order of each paper's best hit. A notebook hit opens the paper's notes at its block, selected and flashed.
  - Passage vectors are made when first needed and kept in memory by model and text, not in files: notes change too often. A search waits up to 10 s for them, then answers by words alone, and the vectors are ready for the next search.

## As built (stage 3, 15 December)

- **Whole-library export,** from "Download every note" in the Notes view:
  - **Markdown:** a zip with a folder "Paprish notes <date>" holding one file per paper that has notes or highlights. Each file is the same Markdown as a single paper's export. Papers with the same title get "(2)" and so on. The zip is made in the browser with fflate (MIT, loaded only when asked for), so the format stays in one place: `lib/notesMarkdown.ts`.
  - **JSON:** every such paper with its id, title, authors, year, DOI, arXiv id and link, its notebook (Markdown and the editor's document), and its highlights with page, quote, comment, colour and boxes.
- **Copy as Markdown** is the copy button in a paper's notes panel, from stage 1.
- **Chat answers into the notebook:** "Keep in my notes" on an answer adds it to the end of the notebook as Markdown, with page numbers for its citations, followed by each cited sentence as a blue quote. It no longer makes a note on the PDF; "Highlight the cited sentences" still marks the PDF.
- **Voice in the notes:** the notes header has a microphone and a read-aloud button, each shown only when the speech server can do it.
  - Each settled stretch of speech goes in at the cursor. Words still being said show in a "Listening…" strip, and any left unsettled when dictation stops are added from the full text.
  - Read-aloud reads the selection, or the whole notebook when nothing is selected, in the chosen voice.
- **Pictures in notes:**
  - "Cut out part of a page for the notes" (the scissors beside the PDF) reuses the chat's cutter, and the cut-out goes to the end of the notebook. Pictures can also be pasted or dropped in.
  - The API keeps them by content hash in a `notes` folder beside the paper's PDF, not `data/notes/<note id>/` as planned, so they go when the paper is deleted and a notebook need not exist first.
  - A file is accepted only if its first bytes say PNG, JPEG, GIF or WebP, and up to 10 MB.
  - The document keeps the API path (`/papers/{id}/notebook/pictures/{hash}.png`); the editor draws it from the API's address, and Markdown exports write the whole address.
- **Links to map topics:**
  - Typing `@` offers the map's topics whose names hold what follows, those starting with it first. A link keeps the topic's id and a copy of its name, so it still reads right if a later map drops the topic; it is then greyed and opens nothing.
  - Clicking a link selects the topic on the map and flies to it. In Markdown a link is `@name`.
  - Each linked topic gets a small notebook badge at its card's corner. It is drawn over the map, not in the WebGL scene, and clicking it opens the notes at the first block that links the topic. The badges come from the notebook's document, loaded once per paper and kept current as you type.
  - The `/` and `@` menus share one menu.
  - Showing a block now flashes it with a ProseMirror decoration. A class set on the paragraph was redrawn away at once, so search hits never flashed.
- **The chat reads your notes:** the paper chat's document gets, after the paper, a section marked as the reader's own notes: the notebook's Markdown, then each commented highlight as `On "quote" (page N): comment`, up to 12,000 characters. The chat prompt says to call them "your notes" and never cite them as the paper.

## Building it

### Stage 1, by 18 December: a notebook per paper
1. Notes table, store, routes and models, with version checks and tests.
2. The editor panel in the dock: rich text, Markdown shortcuts, the `/` menu, maths, autosave, and a notice on a version conflict.
3. Quotes from highlights: "Add to notes", dragging from the sidebar, jumping back to the page, and the state where the highlight is gone.
4. Markdown export of one paper: highlights, then the notebook.

### Stage 2: the annotated PDF, and every note in one place
5. Annotated PDF export.
6. The library's Notes view: every notebook and highlight, with filters and tags.
7. Notes in library search, by word and by meaning.

### Stage 3: the rest
9. Topic links with `@`, and note badges on the map.
10. Pictures: cut-outs and pasted images.
11. Dictation into notes, and read-aloud of a note.
12. Chat answers kept into the notebook with their citations as quotes. The chat can also be asked about your own notes.
13. Whole-library export (a Markdown zip and JSON) and Copy as Markdown.

Each step gets e2e tests and a screenshot in its doubleyou journal.

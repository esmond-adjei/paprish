# Backlog

Features agreed on but not started. Each gets a decision record when work begins.

## Read-along chat assistant

Requested by Esmond, 11 December 2026. Build after the current features. Extends "Ask the paper" in SPEC section 3 (v2).

**What he asked for:** an assisted chat agent beside the paper, to help while reading: ask questions, get meanings, and similar.

**Proposed shape, to confirm before building:**

- A chat panel on the paper page, usable next to the PDF, the map or both.
- Ask about the whole paper, or about selected text or a map topic. "Explain" joins the colours and Note in the bar that appears on selected text.
- Meanings of terms, symbols and equations as this paper uses them, in plain words.
- Answers cite the sentences they rest on. Clicking a citation scrolls the PDF to it, like a map quote. As in extraction, the model returns sentence ids and code copies the quotes.
- Answers separate what the paper says from general background knowledge, and say so when the paper does not answer.
- Conversations are saved per paper, and an answer can be kept as a note.

**Already in place:** the parsed document with sentence ids and positions, the map, notes, and the model selector (`packages/llm`). The selector only does structured, one-shot requests, so streamed chat replies need adding.

**Open questions:**

- Does it only answer, or may it also act, such as adding highlights or map topics?
- One paper at a time, or the whole library?
- The same model as map building, or its own choice in Settings? The local model handles one request at a time well, so chat would compete with a map being built.

## Rearrangeable panels

Requested by Esmond, 11 December 2026. Build after the current features.

**What he asked for:** support rearranging (repositioning) the windows.

**Proposed shape, to confirm before building:**

- Move the paper page's panels by dragging their headers: map, PDF, topic details, outline, reader panel, and the chat assistant once it exists.
- Drop a panel to the left, right, top or bottom of another, or onto it to make tabs. Every divider resizes.
- The arrangement is remembered, with a "Reset layout" action. Map, Both and PDF stay as one-click presets.
- Every move also works from the keyboard or a menu, not only by dragging.

**Today:** the map is always left and the PDF right, with one draggable divider. Topic details sit on the right, or at the bottom when the map is narrow. The map already adapts to whatever size it is given.

**Order:** settle this before building the chat panel, so chat is made as a movable panel from the start.

**Open questions:**

- Docked panels only, or also free-floating ones and separate browser windows (for a second monitor)?
- One arrangement for all papers, or one per paper?

## Zotero library, and maps on request

Requested by Esmond, 11 December 2026. Build after the current features.

**What he asked for:** connect to the Zotero database and load that library into the app. A whole library arriving at once means a PDF must no longer go through the model by itself: the user starts that with a click.

### Maps on request

Do this first, since an import depends on it.

- Adding a paper, by upload, arXiv link or Zotero, only stores and parses it. Reading, highlights, notes, find and citations work without the model.
- "Build the map" on the paper page and in the library starts the model. Finding key terms is its own click, and also runs as part of a map build.
- The library shows which papers have no map yet, and can build several chosen papers in turn.
- **Today:** every added paper goes straight on to key terms and the map. `library.py` runs parsing and extraction as one job, and needs to stop after parsing. Papers also need a "no map yet" state.

### Zotero import

**Proposed shape, to confirm before building:**

- Connect in Settings, then pick collections or everything. Titles, authors, year, collections and tags come along, with the PDFs.
- Read only: Paprish never writes to Zotero.
- Importing again adds what is new and skips papers already here, matched by file or arXiv id.

**Ways to connect, to check when work begins:**

- The local API of the running Zotero app, which fits local first and avoids reading its files directly.
- The `zotero.sqlite` file and `storage` folder, which work with Zotero closed. Its format is internal to Zotero and may change, and the file is locked while Zotero runs, so read a copy.
- The Zotero web API, for libraries not on this computer. It needs an API key, and keys stay in the environment today.

**Open questions:**

- One-time import, or stay in step as the Zotero library changes?
- Copy the PDFs into Paprish, or read them where Zotero keeps them?
- Bring Zotero's own highlights and notes across too?

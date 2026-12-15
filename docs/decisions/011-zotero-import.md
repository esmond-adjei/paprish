# 011: Importing a Zotero library

Date: 11 December 2026. Status: built.

Esmond asked to connect to the Zotero database and load that library into Paprish. Maps on request (010) came first, so an import never starts the model.

## How we connect

We read a copy of `zotero.sqlite` and the `storage` folder in Zotero's data folder: the one chosen in Settings, else `PAPRISH_ZOTERO_DIR`, else `~/Zotero`. A chosen folder is checked for `zotero.sqlite` before it is saved, and can be changed or reset at any time.

- It works whether Zotero is open or closed, and needs no setting in Zotero. The local API of Zotero 7 is off by default (it answered "Local API is not enabled" on this machine), and turning it on is a change in the user's own app.
- Zotero locks its database while it runs, so we copy the file (and its `-wal` file, if any) to a temporary folder and read the copy.
- The database format is internal to Zotero. The tables we read (`items`, `itemData`, `creators`, `collections`, `itemAttachments`, `itemAnnotations`, `tags`) have been stable for years, and all reading is in `packages/pipeline/src/paprish_pipeline/zotero.py`, with a test that builds a small library.
- The Zotero web API would reach libraries on other computers, but needs a key. Left for later.

## Choices for the open questions

- **One-time import, repeatable.** Importing again adds only what is new. A paper already here is matched by its Zotero item key, the PDF's hash or its arXiv id. Paprish does not follow later changes in Zotero.
- **PDFs are copied** into Paprish's data folder, so moving or deleting a file in Zotero does not break a paper.
- **Highlights and notes come across**, as a choice that is on by default. Highlights and underlines become highlights with their quote and comment; notes and text boxes become notes. Ink and image annotations are skipped. Zotero's eight colours map to the reader's; other colours go to the nearest one. Zotero measures from the bottom of the page, we from the top, so boxes are flipped using each page's height.
- **What comes along**: title, authors, year, venue, DOI, arXiv id (from the URL, archive id, DOI or extra field), tags and collections, shown as "Parent / Child". Choosing a collection includes its subcollections. Items without a PDF file on disk are counted and left out.
- **Never written**: Paprish opens only the copy.

## Effects elsewhere

- Papers carry `tags` and `collections`. The library filters by collection and finds by tag.
- Parsing runs two papers at a time, so a large import does not swamp GROBID.

## Update, 2026-12-14: the web API

A library kept on another computer comes through zotero.org's web API. The user pastes a private key made at zotero.org/settings/keys. Paprish checks it against `/keys/current`, which also gives the user id, and keeps it in its own settings; the key is never sent back to the browser, and Disconnect deletes it. The web reader (`packages/pipeline/src/paprish_pipeline/sources/zotero_web.py`) gives the same records as the local one, so matching, collections, tags and highlights work the same. Only PDFs stored on zotero.org can be fetched: linked files, and files synced through WebDAV, are reported as failed with the reason. Reads are cached by the library's version, so checking again costs one request when nothing changed.

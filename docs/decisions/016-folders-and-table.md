# 016: Folders and a table view for the library

## Decision

- **Folders are the collection paths papers already carry**, written "Parent / Child", the form Zotero imports arrive in. A Zotero import therefore lands in folders named after its collections with no extra step. A small `folders` table keeps folders that hold no papers yet.
- A paper can sit in several folders, as in Zotero. Moving a paper takes it out of the folder it was dragged from (or out of all of them, from All papers or Library) and puts it in the target. The "Move to folder" menu puts it in exactly one.
- **Library** lists papers that sit in no folder; **All papers** lists everything. Deleting a folder deletes its subfolders too, and never the papers: they only leave the folder.
- Renaming a folder rewrites the path on every paper inside it and its subfolders. A folder cannot move inside itself.
- A paper added while a folder is open is filed in that folder.
- **The table view** follows reference managers: dense striped rows, click to select, double-click or Enter to open, arrow keys to move. Any column sorts, and blank cells sort last either way. Columns resize by dragging a header edge (double-click resets it). The title takes the spare width until it is resized. Sort, widths, the List/Table choice and the open folder are kept in the browser.

## Why not

- **Tags as folders.** Tags are flat and many; folders are a tree people arrange by hand, which is what Zotero collections already are.
- **A folder per paper only.** It would lose Zotero's multi-collection items on import.

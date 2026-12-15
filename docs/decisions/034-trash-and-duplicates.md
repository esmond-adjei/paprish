# 034: Trash and duplicates

Date: 15 December 2026. Status: built.

**Trash.** Deleting a paper sets `papers.deleted_at`; nothing else changes, so restoring brings back everything made in it. Only "Delete for good" and "Empty Trash" remove the row and the files. Nothing empties itself.

- arXiv ids and file hashes are unique, so adding a trashed paper again restores it.
- A Zotero import skips trashed papers, so it doesn't bring them back.

**Finding duplicates.** Two papers are copies when they share an arXiv id (any version, or its DOI), a DOI, or a title and an author's surname. Without authors on both, a shared title counts only from four words. Pairs marked "Not duplicates" are kept in `not_duplicates`.

**Merging.** The reader picks the copy to keep. The others give it their highlights, chats, notes, tags, folders and any details it lacks, then go to the trash.

- Copies can be laid out differently, so each quote is looked up in the kept PDF. A highlight whose words aren't there keeps its quote but loses its mark, as a mark over the wrong words is worse than none.
- Maps don't move: they cite sentences of their own PDF. The copy with a map is suggested first.
- Reading time stays with the merged copy and is counted for the kept one, until the copy is deleted for good.
- `papers.merge` records what moved. Restoring the merged copy takes it all back, except what the reader has changed since.

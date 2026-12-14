# 031: What kind of work a paper is

Date: 14 December 2026. Status: built.

Each paper has a kind, and its icon in the library and on its tab shows it, as in Zotero. The kinds are:

- journal article
- conference paper
- preprint
- thesis
- book
- book chapter
- report
- manuscript
- web page
- document, for anything else

Where a paper's kind comes from:

- **Zotero imports** keep Zotero's item type. Papers imported before kinds were kept get theirs the next time the Zotero settings are read; only papers with no kind yet are changed.
- **Everything else** is guessed when the record is built, so the guess improves as the rules do:
  - a venue that names a conference, proceedings, workshop or symposium, or a known conference such as ICC, NeurIPS or KDD, makes it a conference paper;
  - an arXiv id, or no venue at all, makes it a preprint;
  - any other venue makes it a journal article.
- **Exception:** "Proceedings of the IEEE" is a journal.

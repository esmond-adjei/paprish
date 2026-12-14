# 030: One search key

Date: 14 December 2026. Status: built.

Before this, Ctrl K found a paper in the library and searched the map on a paper page, and Ctrl F found text in the PDF. The other search boxes had no key, and readers could not tell which key did what.

Now Ctrl K searches where the reader is, and Ctrl F does exactly the same:

- "Where" is the place last clicked or focused. Its innermost panel with a search wins:
  - in the PDF, find in the PDF;
  - in the reader's Terms list, find a term;
  - on the map, search the map;
  - in the model picker, find a model.
- When that place has no search, the page's main one is used. That is the map on a paper page, then the PDF; on other pages, the page's search box.
- Every search box shows Ctrl K. A search box joins by being a `SearchField`. Anything else joins with `useSearchKey`. A `data-search-scope` attribute marks the area a search box belongs to.

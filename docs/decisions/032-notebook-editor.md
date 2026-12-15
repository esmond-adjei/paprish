# 032: The notebook editor and its document

Date: 15 December 2026. Status: built (stage 1 of `docs/design/note-taking.md`).

Each paper has one notebook, written in **Tiptap 3** (3.35.2) and opened as a panel in the paper's dock.

Why Tiptap:
- It is ProseMirror with a headless React layer, so it takes Paprish's own styles.
- It is MIT-licensed, works with React 19, and has an official Markdown extension.
- Custom blocks are plain node types: the paper quote is one, and topic links and pictures will be too.
- Only free extensions are used. The Pro ones, such as comments and AI, are not.

Alternatives weighed:
- **BlockNote:** Notion-like out of the box, but heavier and harder to fit to the app's look.
- **Lexical:** thinner Markdown support and fewer ready blocks.
- **A plain Markdown box:** can't hold a quote that opens its page.

The document:
- **Source of truth:** the editor's JSON, in `notes.doc`. The server never reads into it.
- **`notes.text`:** Markdown made from that JSON on every save, for search, export and the chat. It's derived, so it can be remade at any time.
- **`notes.version`:** goes up by one on each save. A save names the version it builds on, and a stale one gets 409. The window that lost then shows the saved notes and says why. Nothing is merged, and nothing is overwritten without a word.
- **Quotes:** a `paperQuote` block holding the highlight's id plus a copy of its text, page, colour and boxes. A quote still reads, and still opens its passage, after its highlight is deleted.

Left out for now:
- **Tiptap's block drag handle,** because it needs the collaboration packages and Yjs. Quotes already move by dragging.
- **Collaborative editing,** which is out of the plan.

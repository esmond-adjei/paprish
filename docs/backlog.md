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

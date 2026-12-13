# 028: Asking about a figure or equation

Date: 13 December 2026. Status: built.

A figure, a table or an equation is often the part of a paper a reader most needs explained, and the part its text layer handles worst. The PDF's text gives an equation as scattered symbols, and GROBID's figure boxes cover only the caption, not the graphic.

## What was built

- **A cutting tool in the reader's toolbar.** The reader drags a box around anything on a page, and the chat opens with that part attached as a picture, shown as a thumbnail on the chip.
  - The picture is cut from the page as it was drawn, at up to 1600 pixels on its longest side. The dark and sepia page themes are only a CSS filter, so the picture always has the page's own colours.
  - Escape or the button puts the tool away.
- **The picture goes to the chat model with the question,** as a PNG or JPEG data URL. Each provider turns it into its own image format: OpenAI-style image parts, Anthropic image blocks, or an ACP image block for an agent that says it accepts images. An agent that does not accept them says so before it is asked anything.
- **The prompt says where the picture came from,** and asks for an equation to be explained term by term, using the paper's own definitions. The paper's text goes with it as usual.
- **The picture is never saved.** The question and the page it came from are saved; a later question in the same chat does not see the picture again.

## Why no separate vision model setting

The default local model, qwen4:35b-a3b, can see: Ollama lists `vision` among its capabilities. Measured on a cut of an epsilon-greedy policy equation from a library paper, it named every symbol correctly in 16 seconds. Claude Code's ACP agent, the chat model in use, also accepts images (`promptCapabilities.image`). A second setting would add a choice most readers never need. If the chosen model cannot see, its own error is shown.

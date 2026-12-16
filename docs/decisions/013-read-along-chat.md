# 013: Asking about a paper

Date: 12 December 2026. Status: built.

Esmond asked for a chat assistant beside the paper, to help while reading: ask questions, get meanings. It is the "Ask the paper" idea from the brief, built as a panel in the paper page's dock.

## What it does

- An **Ask** panel, opened from the top bar or the Panels menu, placed beside the PDF and the map like any other panel.
- **Explain** joins the colours and Note on selected text: it opens the panel and asks for the passage in plain words. **Ask about this topic** in topic details attaches the topic, so the next question is about it.
- **Answers cite the sentences they rest on.** The model writes sentence ids such as `[s0042]`; code checks each against the parsed document, copies the quote and its position, and drops ids that do not exist. Each citation shows as a number; clicking it scrolls the PDF to the sentence.
- **The paper and background knowledge stay apart.** Outside knowledge is rare: only when the reader asks for it or the answer needs it. It goes in one closing paragraph that starts "Beyond the paper:", shown in a muted style. Code removes any citation the model puts in that paragraph, because those words are not the paper's. When the paper does not answer, the reply says so first.
- **Each paper keeps a list of conversations** (`chats`, `chat_messages`). A new conversation is named after its first question; the list shows them newest first, and each can be renamed or deleted. **Keep as note** saves an answer as a note on the first sentence it cites, with page numbers in place of the markers.
- Answers stream as they are written. Stop keeps what was written so far.
- **An answer runs on the server, not in the page.** Reloading or closing the tab while it is written does not lose it: the page rejoins the answer in progress and shows the rest as it arrives.

## Choices for the open questions

- **The reader acts, the assistant suggests.** The assistant does not add highlights, notes or map topics by itself. Each answer offers **Keep as note** and **Highlight the cited sentences**, which turns every sentence the answer cites into a yellow highlight, skipping any already highlighted. So "find every claim about runtime" becomes highlights in one click, with no tool calls for a small local model to get wrong. Adding map topics waits until the map can be edited by hand.
- **One paper at a time.** Each conversation sees one paper's text. Questions across the library need search over many papers, a larger piece of work.
- **The same model as map building**, the one chosen in Settings, through a new `chat` stage with low effort and a shorter output limit, so replies come quickly. Chat does not wait for a map being built; on a local model that answers one request at a time, a reply may be slower while a map is building.

## Details

- The whole paper goes to the model with every question, as numbered sentences, ahead of the conversation, so the Anthropic provider caches it and later questions are cheap. The last eight turns are kept as history.
- Providers gained a streaming `chat` call beside the structured one: the Anthropic SDK's message stream, and the chat completions stream for OpenAI-compatible servers, including local ones.
- The API streams server-sent events from `POST /papers/{id}/chat`: the saved question, the text as it comes, then the saved answer, or an error. A failed answer removes its question, and the panel gives the question back to try again.

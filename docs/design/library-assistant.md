# The library assistant

Date: 13 December 2026. Status: shelved on 13 December 2026, picked up again on 15 December 2026 from the task "Library agent ui update", whose screenshot asks the library chat to move a paper into a folder.

The paper chat answers about one paper and cites its exact sentences. The library assistant is a second chat, for the whole library: it reads across papers, helps think, finds new papers and helps keep the library in order. The paper chat stays as it is.

It grows out of the library question box (`AskLibrary`, `POST /library/ask`). That box does one BM25 search over every sentence and answers once from the passages it finds. The assistant instead lets the model look things up itself, in as many steps as it needs, through a small set of Paprish tools.

## Tiers

1. **Read and think.**
   - Search and compare across papers.
   - Brainstorm with links to the claims behind each idea.
   - Find gaps: questions no paper answers, results that disagree, limitations that recur.
   - Read-only.
2. **Find papers.**
   - Search free sources, arXiv and OpenAlex, for papers the library lacks.
   - Each find is shown as a card with its title, authors, year, abstract and why it was suggested. Nothing is downloaded until the reader presses Add on that card, which uses the import flow that exists now.
3. **Look after the library.**
   - Suggest folder moves, renames, merged duplicates, fixed metadata and maps to rebuild.
   - Changes are only ever proposed: a batch is shown as a list of changes, applied when the reader presses Apply, and kept as one step that Undo reverses.
   - Nothing is ever deleted outright.

## Tools

The tools are defined once, in the API, with their inputs and outputs in `packages/schema` like every other record.

| Tool              | Tier | Does                                                                                                  |
| ----------------- | ---- | ----------------------------------------------------------------------------------------------------- |
| `list_papers`     | 1    | Papers with title, authors, year, folder, map status; filters by folder, year and words in the title. |
| `search_passages` | 1    | The BM25 search of `library.py`, returning sentences with their ids.                                  |
| `paper_overview`  | 1    | A paper's gist, question, methods, results, claims and limitations, from its map.                     |
| `read_sentences`  | 1    | Given sentence ids, the sentences with their neighbours.                                              |
| `find_papers`     | 2    | arXiv and OpenAlex search; returns candidates, never downloads.                                       |
| `suggest_papers`  | 2    | Puts chosen candidates on the answer as cards the reader adds with a click.                           |
| `propose_changes` | 3    | A batch of library changes for the reader to apply or drop.                                           |

The tools that change anything only create proposals. Every change goes through the reader's click in the app, so a model, a local one included, never changes the library on its own.

## Two ways to reach the tools

- **Models with native tool calls** (Ollama's qwen4 through the OpenAI-compatible provider, and the Anthropic provider): Paprish runs the loop. It sends the tools with the question, runs each call and returns the result, with a cap on steps.
- **ACP agents** (Claude Code, OpenCode): Paprish serves the same tools as an MCP server inside the API, on localhost, and names it in `session/new`'s `mcpServers`. That list is empty now. The agent runs its own loop. Its other permission requests stay declined, as now, so it reaches the library only through these tools.

## Answers stay checked

- Answers cite as `[paper_id:s0042]`, as the library box does now.
- Code copies each quote from the document; a citation to a sentence the model was never shown is dropped.
- A claim read from a map topic links to the topic as well as to its sentences.

## The page

- The library box becomes a chat with saved threads, in a panel on the library page.
- Each tool call shows as one quiet line, such as "Searched for 'edge offloading' in 17 papers", that opens to show what it returned.
- Candidates and proposed changes show as cards with their buttons inside the thread.

## Order of work

1. Tier 1:
   - the tools and their schema;
   - the native-tools loop for qwen4;
   - the chat with threads;
   - tests with a fake model that calls tools.
2. The MCP server and ACP wiring, so Claude Code can use the same tools.
3. Tier 2, then tier 3 with its undo log.

## Open questions

- Whether qwen4 at 35B-A3B plans tool calls well enough over many steps. To be measured on library questions before tier 2.
- How much of a paper's map fits in one `paper_overview` result before it crowds out the rest. Start with the brief's selection (`briefOf`), about a dozen topics.

## As built

### Step 1: tools in the model layer, and the tier 1 loop (15 December 2026)

- **Model layer:** `paprish_llm` has `Tool`, `ToolCall`, `ToolResult`, `Step` and `ToolRequest`, and the Anthropic and OpenAI-compatible providers have `step()`.
  - A step streams reasoning and text, then returns the whole turn with the provider's own replay: Anthropic's content blocks, thinking included, or the OpenAI assistant message with its `tool_calls`.
  - A server that rejects tools raises `ToolsUnsupportedError`, and `/library/ask` then answers once, as before. ACP agents take that path until the MCP step.
  - Tool inputs are small (a query, a number, some sentence ids), so Anthropic's eager input streaming stays off and the API validates them.
- **The loop** (`paprish_pipeline/assistant.py`):
  - Up to 8 model turns. The last tool results tell the model to answer now.
  - Each call shows as a quiet line ("Searched the papers for …" · "12 sentences from 5 papers"), sent while it runs and kept with the answer.
  - Arguments that are not JSON, and unknown tools, go back to the model as errors.
- **Tools:** `list_papers` (words in the title, a folder), `search_passages`, `paper_overview` (abstract, gist and up to 14 main points of the map, each with sentence markers) and `read_sentences`.
  - Papers are numbered as the model first meets them. A citation survives only if the tools showed that sentence.
- **Conversation:** the last three library answers go along as earlier turns, with their markers removed, so a follow-up can lean on them.
- **Checked on the local qwen4:35b-a3b:** it took the tools, and made three searches in parallel on its first step, in 13 s.

### Step 2: filing papers from the chat (15 December 2026)

- **The tool:** `propose_changes` takes a list of changes, each a paper number, an action and a folder path or tag. The actions are move to a folder (out of its others), add to or take out of a folder, and add or remove a tag.
  - Bad changes (no such paper, removing a tag the paper lacks, an unknown action) go back to the model as refused, and the rest stand.
  - It changes nothing. The changes ride on the answer as a `LibraryProposal`.
- **The card:** under the answer, the changes are listed in plain words with Apply. `POST /library/answers/{id}/apply` makes them, remembers each paper's folders and tags from just before, and the card then offers Undo (`.../undo`), which puts those back.
  - A second Apply or Undo is refused with 409.
  - Folders that do not exist yet are made.
  - The library page fetches papers and folders again after either.
- **Context:** `list_papers` now starts with the library's folders, so the model can pick an existing one.
- **Not here yet:** renames, merging duplicates and fixing metadata, which the design lists under tier 3.

### Step 3: conversations, laid out like the paper chat (15 December 2026)

- **Threads:** answers belong to a conversation (`library_threads`).
  - `POST /library/ask` continues the `thread_id` it is given, or starts a conversation named by the question.
  - Follow-ups lean on the last three answers of their own conversation only.
  - `GET /library/threads` lists conversations, latest first. `GET`, `PATCH` and `DELETE /library/threads/{id}` read, rename and delete one.
  - Answers kept before conversations existed were moved into one called "Earlier questions".
- **The pane:**
  - The header carries the paper chat's conversation switcher, with rename, a new-conversation button and delete with a Keep/Delete check.
  - A turn reads as in the paper chat: the question, folded reasoning, the answer, then a row of actions that shows on hover (always on the latest) with the model's logo and name at the right.
  - The latest answer can be asked again, which replaces it.
- **Look-ups:** each tool call is one quiet line ("Searched the papers for … · 12 sentences from 5 papers"). Opening it shows what the tool returned, without the numbers and sentence ids only the model uses (`AssistantStep.detail`, up to 4,000 characters). Saved answers fold the lines under "Looked things up N times".
- **Thinking:** the model's reasoning streams in live as in the paper chat and is kept on the answer.

### Step 4: finding papers outside the library (15 December 2026)

- **Search:** `paprish_pipeline.sources.discover.find` asks OpenAlex and arXiv at once and takes from each in turn.
  - A paper both return is kept once, and the OpenAlex record lends it its citation count.
  - OpenAlex records find their arXiv copy from an arXiv DOI or an arxiv.org location.
  - If one source is down, the other's papers still come back.
  - Requests carry only the query and the app's generic user agent.
- **Tools:** `find_papers` returns candidates numbered C1, C2…, saying which the library already holds. `suggest_papers` (the plan's `propose_add`) puts the chosen ones on the answer (`LibraryAnswer.suggestions`), each with a sentence on why.
- **Cards:** each suggestion shows authors, year, citations, the reason and a folded abstract.
  - A paper on arXiv adds with one click through the existing arXiv import; nothing downloads before that click.
  - Other papers link to their page.
  - A paper already in the library opens instead.
- **Tests:** API tests swap the search for a fake, so they never reach the internet.

# Paprish

Research papers as interactive, verifiable maps. Every node links back to the sentence it came from.

Paprish runs locally for one user. The brief is [SPEC.md](SPEC.md). Decisions that changed it are in [docs/decisions](docs/decisions).

## Run it

Requirements: Docker, uv, pnpm 10, Node 24.

```sh
cp .env.example .env     # optional: pick models, add provider keys
make install             # Python and JS dependencies
make up                  # Postgres and GROBID in Docker
make dev                 # API on :8000 and web on :3000, reloading on save
```

| Service  | URL                        |
| -------- | -------------------------- |
| Web      | http://localhost:3000      |
| API docs | http://localhost:8000/docs |
| GROBID   | http://localhost:8070      |
| Postgres | localhost:5434             |

## Develop

```sh
make check   # lint, types, tests and generated-file drift, Python and TypeScript
make e2e     # browser tests in your installed Chrome
make bench   # 60 fps check at 2,000 nodes on a production build
make eval    # how much of each paper its map holds; report in eval/reports (decision 019)
make eval-review  # check the generated questions by hand, to build the golden set
make gen     # after editing packages/schema/src/papergraph/graph.py or api.py
```

`/demo` shows the sample map without the API. `/demo?synthetic=2000&seed=3` loads a generated graph of that size.

`/design` shows the design system: every token and shared control, in both themes and both densities. `/design/library` and `/design/paper` are mockups of where the library and the paper page are heading.

## Using the map

The map opens on the paper's main claim with its branches around it. Click a branch to open it; its details slide in on the right.

| Do this                    | To                                              |
| -------------------------- | ----------------------------------------------- |
| Click a topic              | select it, and open it if it is closed          |
| Click a number badge       | open a branch without selecting it              |
| Double-click an open topic | close it                                        |
| Drag, scroll, pinch        | move around and zoom                            |
| Ctrl K or `/`              | search titles, summaries and source quotes      |
| Arrow keys, Space          | move between topics, open or close one          |
| Tab, Enter                 | walk topics by importance, read the details     |
| Esc                        | close search or the key, then clear a selection |

The outline (top left) lists every topic as a tree. Key (top right) explains the colours and marks.

`packages/schema` is the single source of truth: `graph.py` for maps, `document.py` for parsed papers, `api.py` for what the API sends. `make gen` exports the JSON Schemas and regenerates `apps/web/src/types/`. Never edit generated files by hand; `make check` fails on drift.

## Using the app

Everything is done in the browser at http://localhost:3000.

- **Library** (`/`): paste an arXiv link, or add or drop PDFs. The paper opens at once, ready to read. Build its map from the paper or its menu, or choose several papers marked "No map yet" and build them in turn. Find, rename, stop, retry and delete papers here.
- **Paper** (`/p/<id>`): the map and the PDF side by side, or either one alone. The map draws the paper five ways, switched with the bar on the map or keys 1 to 5: the mind map, layers (an outline down to the source sentences), the argument (evidence, methods, claims and thesis, with arrows), citations (prior work by theme and year), and the depth stack, each level of the paper on its own floor. The 3D button or D tilts any view into 3D; drag to turn, scroll to zoom, or in the depth stack scroll to dive down the floors. The window bar at the top has a button for each window (PDF, map, chat, notes, cards): click one to fill the page with it, drag it to place the window beside the others, or choose Split for the PDF and the map together. Its last button chooses which windows the bar has; the arrangement is remembered. Source quotes are highlighted in their branch colour. Click a highlight to open its topic, or a topic to see its quote. Select text to highlight it or write a note. Hover a citation to see the work, or a dotted underline to see what a term means. Ask about the paper in the chat, or choose Explain on selected text: answers cite the sentences they rest on, and a citation opens its place in the PDF. The Cards window asks questions written from the paper, and its answers are remembered: they come back on a widening schedule, can sit in the PDF's margin, and fade topics on the map as they are forgotten. Ask the chat for questions on anything in the paper and it writes them. The library's Daily five mixes questions from every paper you have read. A paper without a map offers to build one; the menu builds a new version, and earlier versions stay available.
- **Settings** (`/settings`): the model that builds maps, your own providers (connect one with an API key and pick which of its models to offer), agents such as Claude Code, Codex or OpenCode connected over ACP, the model or agent that answers questions, whether maps build as soon as a paper is added (off by default), importing from Zotero, the theme, and which services are running.
- **Zotero**: Settings imports the whole library or chosen collections, with titles, authors, collections, tags, PDFs and your Zotero highlights and notes. Paprish reads a copy of `zotero.sqlite` and never writes to Zotero; importing again adds only what is new. The library can then be filtered by collection.

## Models

Every LLM stage goes through `packages/llm`. The default is `qwen4:35b-a3b` on the local Ollama server; change it in Settings, or switch a single stage in `.env`. To use a hosted model, connect its provider under **Your own providers** in Settings: pick Anthropic, OpenAI, OpenRouter, Google Gemini, Groq, Mistral, DeepSeek, Together, xAI or any OpenAI-compatible server, paste a key, find its models and choose the ones to offer. Keys are kept in `data/providers.json`, readable only by your account.

```sh
PAPRISH_LLM_STAGES__SYNTHESIS__MODEL=anthropic:claude-opus-5-5
```

Coding agents can answer questions too. Under **Agents** in Settings, connect Claude Code, Codex, OpenCode, Gemini CLI, GitHub Copilot CLI or any other agent that speaks the Agent Client Protocol, then choose it as the model that answers questions. Install the agent and sign in to it once in a terminal first; Paprish starts it for each question and turns down every request to edit files or run commands.

Some work needs no language model. Key terms the paper defines are found by rules as soon as it is read, and the model adds the rest when a map is built. Map points are checked by rules and a small entailment model on the CPU first, so the judge model sees only what they cannot settle. Fetch that model once with `make models` (250 MB into `data/models`); without it, maps are checked by rules and the judge model.

See [docs/decisions/004-model-selection.md](docs/decisions/004-model-selection.md), [docs/decisions/022-your-own-providers.md](docs/decisions/022-your-own-providers.md), [docs/decisions/023-agents-over-acp.md](docs/decisions/023-agents-over-acp.md) and [docs/decisions/024-less-model-more-rules.md](docs/decisions/024-less-model-more-rules.md).

## Dictation

The microphone in the question box writes what you say as you say it, in English. Press Enter to send, or the microphone again to stop. Speech is turned into text on this machine by whisper-live, a separate project that serves every app from one Docker container on port 8100: run `make up` there once and it comes back after a reboot. The microphone is hidden while it is not running. Set `NEXT_PUBLIC_SPEECH_URL` if it lives elsewhere. See [docs/decisions/025-dictation.md](docs/decisions/025-dictation.md).

## Layout

```
apps/web/            Next.js 16, React 19, Tailwind 4, TypeScript 7
  src/app/             routes; the paper page, which combines features, lives beside its route
  src/features/        library, settings, map (canvas, views, panels), reader, chat
  src/components/      shared UI; components/ui is the design system
  src/hooks/ stores/ lib/ types/   shared hooks, app-wide stores, API client and helpers, generated types
apps/api/            FastAPI, owns the job runner
  src/paprish_api/     one package per domain (papers, maps, annotations, folders, chat, zotero, settings),
                       each with its routes in router.py and its tables in store.py; main.py wires them
packages/schema/     PaperGraph v2 (Pydantic) and its JSON Schemas
packages/llm/        provider-neutral model selector
packages/pipeline/   job runner and stages: sources, parse, extract, chat, prompts
fixtures/            sample graph, recorded API responses
```

Code that belongs to one feature stays in its folder; code two features share moves to the shared folders. Tests in `apps/api/tests/test_layers.py` and `apps/web/src/layers.test.ts` fail when an import crosses those lines. See [docs/decisions/017-code-layout.md](docs/decisions/017-code-layout.md).

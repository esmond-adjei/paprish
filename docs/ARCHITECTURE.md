# Architecture

Read this if you want to understand, change or fork Paprish, whether you're a person or an AI. If you only want to run it, see [SETUP.md](SETUP.md).

## The idea

You should be able to check everything a map tells you, and never wait to start reading. Three rules in the code make that so:

1. **Every claim leads back to a sentence.** A model names sentence ids; code copies the quote and its place on the page. A model never writes a quote.
2. **Code first, model second.** Rules do what they can do as well. Models do the rest, and code checks what they return.
3. **Reading never waits for a model.** You can open a paper as soon as its PDF is there. Everything else arrives later.

## The parts

```mermaid
flowchart LR
  web["Web app<br/>Next.js, :3000"] -->|"HTTP, server-sent events"| api["API<br/>FastAPI, :8000"]
  api --> pg[("Postgres<br/>:5434")]
  api --> files[("data/<br/>PDFs, caches, keys")]
  api --> grobid["GROBID<br/>PDF parser, :8070"]
  api --> speech["Speech<br/>in the API process, optional"]
  api --> models["Models<br/>Ollama, hosted APIs, agents"]
  api --> web2["arXiv, Crossref,<br/>OpenAlex, Zotero"]
```

One person, one machine, one API process. There is no login, queue or cloud storage ([005](decisions/005-local-first.md)).

## Where things are

```
packages/schema/    papergraph: every record the parts exchange (Pydantic)
packages/llm/       paprish_llm: picks and calls models, whoever makes them
packages/pipeline/  paprish_pipeline: the work on papers, with no database or HTTP
  sources/            arXiv, Crossref and OpenAlex lookups, Zotero
  parse/              PDF to sentences, sections, figures and references
  rules/              what needs no language model: terms, cited works, checks
  extract/            sentences to a map
  cards/              questions for the reader
  prompts/            every prompt, as Markdown
packages/speech/    paprish_speech: dictation and reading aloud, and downloading their models
apps/api/           paprish_api: one folder per domain, with router.py (routes) and store.py (SQL)
apps/web/src/
  app/                routes, and the pages that combine features
  features/           library, reader, map, chat, notes, study, settings
  components/ui/      the design system; see it at /design
  stores/ lib/ hooks/ shared state and helpers
  types/              generated, never edited
docs/decisions/     why things are the way they are, numbered
```

Imports only point down. If you add one that doesn't, a test fails:

- Python: `schema`, `llm` and `speech` import nothing of ours, `pipeline` imports the first two, `api` imports all four. Stores import only the database.
- Web: a feature imports shared code and itself, never another feature. `app/` joins features together.

## What happens to a paper

```mermaid
flowchart LR
  add["Add<br/>arXiv, PDF, Zotero"] --> parse["Parse<br/>GROBID"]
  parse --> ready(["Ready to read"])
  ready -->|Build map| section["Read each part<br/>model"]
  section --> synth["Organise<br/>model"]
  synth --> draft(["Draft map"])
  draft --> refs["Place cited works<br/>model, or rules"]
  refs --> verify["Check every point<br/>rules, small model, judge"]
  verify --> map(["Map"])
```

- **Parse** gives a `DocModel`: sentences with stable ids (`s0042`), each with its page and boxes. If GROBID is down, a simpler parser built on pdfium takes over.
- **Build map** gives a `PaperGraph`: typed nodes and edges, each with the sentences it rests on and whether they support it. Every build is kept as a version.
- `papers/library.py` runs this as one background job per paper. Maps build one at a time. Finished model stages are cached, so a retry picks up where it stopped, and jobs cut off by a restart start again.

## Features, and where to find them

| Feature               | How it works                                                                                                                                 | Code                                                | Why                                                                                                                        |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Library               | Table, list and gallery, folders, trash, duplicates                                                                                          | `features/library`, `api/papers`                    | [016](decisions/016-folders-and-table.md), [034](decisions/034-trash-and-duplicates.md)                                    |
| PDF reader            | Our own on pdf.js. Marks are drawn in a layer over each page, from sentence boxes                                                            | `features/reader/pdfView.ts`                        | [009](decisions/009-pdf-reader.md)                                                                                         |
| Map                   | three.js on one canvas. Each view is a layout function; a plain `Engine` class draws it, only when something changes                         | `features/map/canvas`, `features/map/views`         | [006](decisions/006-canvas-engine.md), [014](decisions/014-four-views.md)                                                  |
| Chat with a paper     | The model gets the whole paper and cites ids; code drops ids that do not exist. Answers go on if you leave                                   | `pipeline/chat.py`, `api/chat/turns.py`             | [013](decisions/013-read-along-chat.md)                                                                                    |
| Chat with the library | The model looks things up with tools and can propose changes, which wait for your approval                                                   | `pipeline/assistant.py`                             | [021](decisions/021-asking-the-library.md)                                                                                 |
| Cards                 | A model writes questions; code keeps those the paper bears out. Answers decide when a card returns                                           | `pipeline/cards`, `api/cards`, `features/study`     | [036](decisions/036-living-cards.md)                                                                                       |
| Notes                 | A Tiptap notebook per paper, with quotes that link to the PDF                                                                                | `features/notes`                                    | [032](decisions/032-notebook-editor.md)                                                                                    |
| Windows and tabs      | Dockview panels, arranged per paper                                                                                                          | `app/(app)/p/[id]/Dock.tsx`                         | [012](decisions/012-rearrangeable-panels.md), [035](decisions/035-window-bar.md)                                           |
| Models and agents     | Anthropic, any OpenAI-compatible server, or an agent over ACP. Each stage can use its own model, e.g. `PAPRISH_LLM_STAGES__SYNTHESIS__MODEL` | `packages/llm`                                      | [004](decisions/004-model-selection.md), [023](decisions/023-agents-over-acp.md)                                           |
| Zotero import         | Reads a copy of Zotero's database, or its web API. Never writes to Zotero                                                                    | `pipeline/sources/zotero*.py`, `api/zotero`         | [011](decisions/011-zotero-import.md)                                                                                      |
| Speech                | Models run in the API process, loaded when used and let go after ten quiet minutes. The buttons hide until they are downloaded               | `packages/speech`, `api/speech`, `stores/speech.ts` | [025](decisions/025-dictation.md), [027](decisions/027-reading-answers-aloud.md), [037](decisions/037-voice-in-the-app.md) |

## Data

- **Postgres** holds everything but files. `apps/api/src/paprish_api/schema.sql` runs at every start, so each change to it must be safe to run again: `create table if not exists`, `add column if not exists`.
- **`data/`** holds PDFs, page pictures, downloaded voice models, sentence vectors, cached model answers and `providers.json` with your API keys.
- **The browser** keeps only preferences and layouts.

## What leaves the machine

When you look up a paper, its details come from arXiv, Crossref or OpenAlex. Your papers' text goes only to the models and agents you connect; with a local model, it never leaves your machine. Your voice doesn't either, unless you point `NEXT_PUBLIC_SPEECH_URL` at another machine. The voice models are downloaded from GitHub and Hugging Face.

The API has no login. It listens on this machine only, and so do Postgres and GROBID. Keep it that way until accounts exist.

## Change something

```sh
make up && make dev   # reloads as you save; API docs at localhost:8000/docs
make check            # lint, types, tests, and generated files up to date
make e2e              # browser tests, in your installed Chrome
make gen              # after changing packages/schema
make eval             # scores maps against the papers; uses the model you set
```

| To add                     | Start here                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------- |
| A field the web app sees   | `packages/schema`, then `make gen`                                                          |
| An endpoint                | The domain's `router.py`; SQL goes in its `store.py`. A new router is listed in `main.py`   |
| A model provider           | `packages/llm/src/paprish_llm/catalog.py`, if it speaks OpenAI's API                        |
| A map view                 | `features/map/views`                                                                        |
| A kind of question         | `papergraph/cards.py`, its check in `pipeline/cards/write.py`, its look in `features/study` |
| A window on the paper page | `app/(app)/p/[id]/Dock.tsx` and `panels.tsx`                                                |

When you write code or words here:

- Tests use a fake model (`paprish_pipeline.testing.FakeSelector`) and no text from real papers. They never reach the network.
- Comment only what the code cannot say, in a line.
- Text that does not fit fades out; it never ends in an ellipsis. Monospace is only for code, keys, paths and ids.
- Every feature must be reachable in the interface. Readers have no terminal.
- Write for the reader: say what they can do, in plain words, and call them "you".
- If you make a choice worth explaining, add a short record to `docs/decisions`.

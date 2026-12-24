# Architecture

Read this to understand, change or fork Paprish. To run it, see [SETUP.md](SETUP.md).

## The idea

Readers can check every point on a map against the paper, and can start reading before any model has run. Three rules in the code support this:

1. **Every claim leads back to a sentence.** A model names sentence ids; code copies the quote and its place on the page. A model never writes a quote.
2. **Code first, model second.** Rules do what they can do as well. Models do the rest, and code checks what they return.
3. **Reading never waits for a model.** A paper opens as soon as its PDF is downloaded. Everything else is added later.

## The parts

```mermaid
flowchart LR
  web["Web app<br/>Next.js, :3000"] -->|"HTTP, server-sent events"| api["API<br/>FastAPI, :8000"]
  api --> pg[("Database<br/>Postgres :5434 or SQLite file")]
  api --> files[("data/<br/>PDFs, caches, keys")]
  api --> speech["Speech<br/>in the API process, optional"]
  api --> models["Models<br/>Ollama, hosted APIs, agents"]
  api --> web2["arXiv, Crossref,<br/>OpenAlex, Zotero"]
```

One person, one machine, one API process. There is no login, queue or cloud storage.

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
apps/api/           paprish_api: one folder per domain, with router.py (routes) and store.py (SQL),
                    or *_store.py for a second one; papers/merge.py has its own SQL, as it spans many tables
apps/web/src/
  app/                routes, and the pages that combine features
  features/           library, reader, map, chat, notes, study, settings
  components/ui/      the design system; see it at /design
  stores/ lib/ hooks/ shared state and helpers
  types/              generated, never edited
```

Imports only point down. If you add one that doesn't, a test fails:

- Python: `schema`, `llm` and `speech` import nothing of ours, `pipeline` imports the first two, `api` imports all four. Stores import only the database.
- Web: a feature imports shared code and itself, never another feature. `app/` joins features together.

## What happens to a paper

```mermaid
flowchart LR
  add["Add<br/>arXiv, PDF, Zotero"] --> parse["Parse<br/>layout model"]
  parse --> ready(["Ready to read"])
  ready -->|Build map| section["Read each part<br/>model"]
  section --> synth["Organise<br/>model"]
  synth --> draft(["Draft map"])
  draft --> refs["Place cited works<br/>model, or rules"]
  refs --> verify["Check every point<br/>rules, small model, judge"]
  verify --> map(["Map"])
```

- **Parse** gives a `DocModel`: sentences with stable ids (`s0042`), each with its page and boxes. A small layout model (PP-DocLayout, 37 MB, downloaded with the first paper) finds headings, figures and references; pdfium gives the text. If the model can't be had, each page becomes plain text.
- **Build map** gives a `PaperGraph`: typed nodes and edges, each with the sentences it rests on and whether they support it. Every build is kept as a version.
- `papers/library.py` runs this as one background job per paper. Maps build one at a time. Finished model stages are cached, so a retry picks up where it stopped; building again over a finished map asks the models anew. Jobs cut off by a restart start again. Deleting a paper stops all work on it.

## Features, and where to find them

| Feature               | How it works                                                                                                                                 | Code                                                |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Library               | Table, list and gallery, folders, trash, duplicates                                                                                          | `features/library`, `api/papers`                    |
| PDF reader            | Our own on pdf.js. Marks are drawn in a layer over each page, from sentence boxes                                                            | `features/reader/pdfView.ts`                        |
| Map                   | three.js on one canvas. Each view is a layout function; a plain `Engine` class draws it, only when something changes                         | `features/map/canvas`, `features/map/views`         |
| Chat with a paper     | The model gets the whole paper and cites ids; code drops ids that do not exist. Answers go on if you leave                                   | `pipeline/chat.py`, `api/chat/turns.py`             |
| Chat with the library | The model looks things up with tools and can propose changes, which wait for your approval                                                   | `pipeline/assistant.py`                             |
| Cards                 | A model writes questions; code keeps those the paper bears out. Answers decide when each returns. Edit, archive or delete any                | `pipeline/cards`, `api/cards`, `features/study`     |
| Notes                 | A Tiptap notebook per paper, with quotes that link to the PDF                                                                                | `features/notes`                                    |
| Windows and tabs      | Dockview panels, arranged per paper                                                                                                          | `app/(app)/p/[id]/Dock.tsx`                         |
| Models and agents     | Anthropic, any OpenAI-compatible server, or an agent over ACP. Each stage can use its own model, e.g. `PAPRISH_LLM_STAGES__SYNTHESIS__MODEL` | `packages/llm`                                      |
| Zotero import         | Reads a copy of Zotero's database, or its web API. Never writes to Zotero                                                                    | `pipeline/sources/zotero*.py`, `api/zotero`         |
| Speech                | Models run in the API process, loaded when used and let go after ten quiet minutes. The buttons hide until they are downloaded               | `packages/speech`, `api/speech`, `stores/speech.ts` |

## Data

- **The database** holds everything but files: Postgres on a server, a SQLite file on the desktop. `PAPRISH_DATABASE_URL` picks it (`postgresql://...` or `sqlite+aiosqlite:///path/paprish.db`). Stores use SQLAlchemy Core, never SQL only one of them understands.
- **Tables** are defined once in `apps/api/src/paprish_api/tables.py`. A change to them needs an Alembic migration in `apps/api/src/paprish_api/migrations/versions/` that runs on both databases; the API applies migrations at start. A library made before migrations is marked as the baseline, `0001`, and upgraded from there.
- **Ids** are random 32-character text (`db.new_id()`), so two devices never make the same one. No table numbers its rows.
- `uv run python -m paprish_api.copy_db <from-url> <to-url>` copies a whole library into an empty database, such as from Postgres into the desktop's SQLite file.
- **`data/`** holds PDFs, page pictures, downloaded voice models, sentence vectors, cached model answers and `providers.json` with your API keys.
- **The browser** keeps only preferences and layouts.

## What leaves the machine

Paper details are looked up on arXiv, Crossref and OpenAlex. Paper text is sent only to the models and agents you connect; with a local model, it stays on your machine. Pictures from the web in a model's answer are not loaded, as their address could carry paper text away. Recordings stay there too, unless `NEXT_PUBLIC_SPEECH_URL` points at another machine. The voice models are downloaded from GitHub and Hugging Face.

The API has no login. It listens on this machine only, and so does the database. Keep it that way until accounts exist. It refuses requests addressed to any name but `localhost` and `127.0.0.1`, so a website cannot reach it by pointing its own name at your machine; `PAPRISH_ALLOWED_HOSTS` adds more names.

## Reasons worth knowing

**Downloaded models.** Each file is pinned and checked against its SHA-256.

**Licences.** Paprish is MIT, so it uses no AGPL code: pypdfium2 instead of PyMuPDF, and our own PDF reader instead of Zotero's. Reading aloud installs phonemizer and espeak-ng, which are GPL 3. They are not part of this repository, but anything that bundles them, such as a desktop app, has to meet the GPL's terms or replace them. The Parakeet dictation models are CC BY 4.0.

**PDF and parsing**

- PDFium is not thread-safe, so every use goes through one lock.
- A panel moved or hidden keeps its state, so the map and the PDF are not drawn again. Dockview's panels trap `position: fixed`, so popups render through `OnTop`.

**Maps**

- Building starts only when asked, so importing a large library does not keep a local model busy for days.
- The model names each map's topics and nests them as the paper needs, within five levels. Topics that stay crowded are sent back to be split, and code removes empty topics and topics of one.
- Points are checked by rules first, then a small entailment model, and only the rest by the language model. The entailment model misses wrong numbers, so the number rules must run before it. It scores pairs one at a time, as padding a batch shifts its scores.

**Chat and agents**

- The assistant proposes changes and never makes them. A citation stays only if the model was shown that sentence.
- An agent runs in an empty folder and has every permission request refused. ACP has no structured output, so for maps the JSON schema goes in the prompt, the reply is checked, and what was wrong is sent back for up to two more tries.
- The API runs the commands given for agents in Settings, so it must listen on this machine only.

**Cards**

- Deleted questions stay in the database, hidden, so neither the map nor a model makes them again.
- Figures named only by a question's source, and all tables, show after the answer, as they may give it away.
- Where the parser found only a figure's caption, its picture is the space above, which may hold other text. No figure questions are set from those.

**Notes and duplicates**

- A save names the version it builds on. An older one is refused and the window shows the saved notes, so nothing is overwritten silently.
- A merged highlight whose words are not in the kept PDF keeps its quote and loses its mark. Maps do not move, as they cite sentences of their own PDF.

**Speech.** The dictation socket checks where the page came from, as browsers do not apply CORS to sockets.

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

House rules:

- Tests use a fake model (`paprish_pipeline.testing.FakeSelector`) and no text from real papers. They never reach the network.
- Comment only what the code cannot say, in a line.
- Text that does not fit fades out; it never ends in an ellipsis. Monospace is only for code, keys, paths and ids.
- Every feature must be reachable in the interface. Readers have no terminal.
- Text in the app and docs follows [WRITING.md](WRITING.md).

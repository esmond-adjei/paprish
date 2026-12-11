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
make gen     # after editing packages/schema/src/papergraph/schema.py
```

The map opens on the sample paper. `/?synthetic=2000&seed=3` loads a generated graph of that size instead.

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

`schema.py` is the single source of truth. `make gen` exports the JSON Schemas and regenerates `apps/web/src/types/`. Never edit generated files by hand; `make check` fails on drift.

## Adding papers

There is no library page yet (decision [009](docs/decisions/009-pdf-reader.md)), so papers are added through the API:

```sh
curl -X POST localhost:8000/papers/arxiv -H 'content-type: application/json' -d '{"url": "https://arxiv.org/abs/1706.03762"}'
curl -X POST localhost:8000/papers -F file=@paper.pdf
curl -N localhost:8000/papers/<id>/events   # follow progress
```

The map then builds with the configured model. Expect several minutes on the local default.

## Models

Every LLM stage goes through `packages/llm`. The default is `qwen4:35b-a3b` on the local Ollama server; switch any stage in `.env`:

```sh
PAPRISH_LLM_STAGES__SYNTHESIS__MODEL=anthropic:claude-opus-5-5
```

See [docs/decisions/004-model-selection.md](docs/decisions/004-model-selection.md).

## Layout

```
apps/web/            Next.js 16, React 19, Tailwind 4, TypeScript 7
apps/api/            FastAPI, owns the job runner
packages/schema/     PaperGraph v2 (Pydantic) and its JSON Schemas
packages/llm/        provider-neutral model selector
packages/pipeline/   in-process job runner and pipeline stages
fixtures/            sample graph, recorded API responses
```

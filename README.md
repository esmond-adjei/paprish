# Paprish

Research papers as interactive, verifiable maps. Every node links back to the sentence it came from.

The brief is [SPEC.md](SPEC.md). Decisions that changed it are in [docs/decisions](docs/decisions).

## Run it

Requirements: Docker, uv, pnpm 10, Node 24.

```sh
cp .env.example .env     # optional: pick models, add provider keys
make install             # Python and JS dependencies
make up                  # whole stack, waits until healthy
```

| Service        | URL                        |
| -------------- | -------------------------- |
| Web            | http://localhost:3000      |
| API            | http://localhost:8000/docs |
| GROBID         | http://localhost:8070      |
| S3 (SeaweedFS) | http://localhost:8333      |
| Postgres       | localhost:5434             |
| Valkey         | localhost:6380             |

For frontend work, `pnpm dev` runs Next.js with hot reload against the same API.

## Develop

```sh
make check   # lint, types, tests, and generated-file drift for Python and TypeScript
make gen     # after editing packages/schema/src/papergraph/schema.py
```

`schema.py` is the single source of truth. `make gen` exports the JSON Schemas and regenerates `apps/web/src/types/`. Never edit generated files by hand; CI fails on drift.

## Models

Every LLM stage goes through `packages/llm`. The default is a local Ollama model; switch any stage in `.env`:

```sh
PAPRISH_LLM_STAGES__SYNTHESIS__MODEL=anthropic:claude-opus-5-5
```

See [docs/decisions/004-model-selection.md](docs/decisions/004-model-selection.md).

## Layout

```
apps/web/            Next.js 16, React 19, Tailwind 4, TypeScript 7
apps/api/            FastAPI
workers/pipeline/    Taskiq workers
packages/schema/     PaperGraph v2 (Pydantic) and its JSON Schemas
packages/llm/        provider-neutral model selector
fixtures/            sample graph, recorded API responses
infra/               docker compose
```

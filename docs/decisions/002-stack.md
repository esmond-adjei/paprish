# 002: Stack and tooling

Date: 11 December 2026. Status: decided.

Esmond asked for the best current tools, not only what SPEC.md named. The core stays (FastAPI, Pydantic, Next.js, three.js, Postgres with pgvector, GROBID). Where the spec's pick was outdated or a clearly better option exists, it changed.

| Area                 | Spec said    | Chosen                                                                 | Why                                                                                                                                      |
| -------------------- | ------------ | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Python               | 3.12         | 3.14                                                                   | Current stable, faster interpreter; every dependency we use ships wheels for it.                                                         |
| Job queue            | arq on Redis | Taskiq on Valkey                                                       | arq is maintenance-only. Taskiq is async-native and typed, with a FastAPI integration. Valkey is the BSD-licensed Redis fork, a drop-in. |
| Postgres             | 16           | 18                                                                     | Current major; async I/O. The pgvector image tracks it. Note the volume mounts at `/var/lib/postgresql` from 18 on.                      |
| Object storage (dev) | MinIO        | SeaweedFS                                                              | MinIO stopped publishing community images. SeaweedFS is Apache-2.0 and speaks S3. Production uses a managed S3.                          |
| GROBID               | unpinned     | 0.9.1 CRF image                                                        | Current release; the CRF image is the light one.                                                                                         |
| JS lint and format   | ESLint       | Biome                                                                  | One fast tool for lint, format and import order, with Next and React rule domains. `next lint` is gone in Next 16.                       |
| JS tasks             | pnpm scripts | Turborepo                                                              | Cached, dependency-aware tasks across the workspace.                                                                                     |
| TypeScript           | strict       | TypeScript 7 (native compiler), strict plus `noUncheckedIndexedAccess` | Works with Next 16.5, much faster type checks.                                                                                           |
| CSS                  | unspecified  | Tailwind CSS 4, tokens as CSS variables                                | Tokens live in one file and drive both themes.                                                                                           |
| React                | unspecified  | React 19 with the React Compiler                                       | Automatic memoisation, which matters for the canvas overlay.                                                                             |
| HTTP test client     | httpx        | httpx2                                                                 | Starlette deprecated httpx in its test client; the Anthropic SDK 2.x is built on httpx2.                                                 |
| Git hooks            | none         | lefthook                                                               | Fast staged-file checks, Biome and ruff.                                                                                                 |

Layout differences from SPEC.md section 5: Python packages use a src layout with unique module names (`papergraph`, `paprish_llm`, `paprish_api`, `paprish_pipeline`) instead of generic `app`, so imports never collide.

Generated types: `apps/web/scripts/gen-types.ts` normalises Pydantic's schema before json-schema-to-typescript so the output has clean interface names and real tuples. The fixture type check inlines the fixture into a `satisfies PaperGraph` expression, because a JSON import widens string literals and would hide enum mistakes.

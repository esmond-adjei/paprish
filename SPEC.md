# Paprish: build spec

Version 1.0, 11 December 2026. Owner: Esmond (product decisions, final say on PRs).
Product name: Paprish (decided 11 December 2026, see `docs/decisions/001-product-name.md`).

This document is the brief for the engineering agent that builds the product. Read all of it before writing code. Files in this pack:

| File                        | What it is                                                                                                                    |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `SPEC.md`                   | This document.                                                                                                                |
| `schema.py`                 | PaperGraph schema v2 in Pydantic. The contract between pipeline, API and frontend.                                            |
| `papergraph.schema.json`    | JSON Schema exported from `schema.py`. Generate TypeScript types from it.                                                     |
| `sample-papergraph.v2.json` | Hand-built PaperGraph of "Attention Is All You Need" (44 nodes, 80 edges). Validates against v2. Use it as the first fixture. |
| `mockup.html`               | Clickable DOM mockup of the four views. Visual and interaction reference only, not a code base. Open it in a browser.         |

---

## 1. North star

Turn a long text document into a structured, interactive map that a reader takes in at a glance and that still carries 90 to 100 percent of the understanding they would get from reading the whole thing. Every piece of the map links back to the exact sentence it came from.

Start with research papers, because they have a stable shape (question, method, results, limits, prior work) and a reader who badly needs this. Design the core so that other document kinds (contracts, policies, technical specs, book chapters) can plug in later as "profiles".

The long-term picture: a paper stops being a PDF and becomes a place. You land on the gist, zoom into the method, see which results hold up which claims, follow a citation into the next paper, and walk a whole field as a connected space, in 2D or in 3D.

Three promises the product makes to every reader. They decide trade-offs:

1. **Glanceable.** The top layer of any paper reads in under a minute (about 150 words or fewer).
2. **Faithful.** Nothing appears without a source sentence. Anything the verify pass cannot confirm is marked, and failures are hidden by default.
3. **Explorable.** Every view is one canvas you can pan, zoom, filter and open up, down to the source text.

## 2. Users and core jobs

- **Researcher triaging papers.** "Is this paper worth my afternoon?" Needs the gist, the contribution and the headline numbers in seconds.
- **Researcher reading deeply.** "How does the argument hold together?" Needs the argument graph, the source text beside the map, and the limits.
- **Student learning a field.** "What came before this, and what changed?" Needs key terms, the citation context and a gentler reading level.
- **Lab or team lead.** "Get the group on the same page about a paper." Needs share links and, later, shared canvases with comments.

## 3. Scope by release

**v1 (MVP), the thing to build first**

- Upload a PDF or paste an arXiv id. Show live progress while it processes.
- Pipeline produces a validated PaperGraph v2 with a verify pass.
- One canvas engine with four 2D views: Mind map, Depth layers, Argument graph, Citation context.
- Reader split: the PDF beside the canvas, with spans highlighted. Selecting either side selects the other.
- Inspector panel, filters, search, keyboard navigation, light and dark themes.
- Personal library, accounts, private share links.

**v2**

- 3D mode for every view, plus the "Depth stack" view: the depth layers as stacked planes you orbit and dive through.
- Ask the paper: grounded questions whose answers are made of nodes and quotes. Now planned as a read-along chat assistant, see `docs/backlog.md`.
- Reading lenses: newcomer or expert wording of the same nodes, generated on demand and cached.
- User edits: rename, re-rank, hide, add notes. Edits survive regeneration of the graph.
- Export: Markdown outline, Obsidian vault, JSON, PNG and SVG of any view.

**v3 and beyond (the big dreams)**

- Library atlas: all your papers as one 3D space, clustered by topic, with citation edges between papers and shared concepts merged.
- Compare two papers: claims aligned side by side, agreements and contradictions drawn between them.
- Literature review builder: pick papers, get a field-level argument graph with its open questions.
- Living papers: watch later work that cites a paper and flag new evidence for or against its claims.
- Team spaces: shared canvases, comments on nodes, reading groups.
- Other document profiles: contracts (parties, obligations, risks), policies, specs.
- Audio tour of a paper and a WebXR walkthrough.

Non-goals for v1: editing the PDF, mobile-first editing (mobile is read and explore), real-time multiplayer, payments.

## 4. System architecture

```
Browser (Next.js app)
  Canvas engine (three.js via react-three-fiber, WebGL2)
  DOM overlay (inspector, menus, search, accessible outline)
  PDF reader (pdf.js)
        |  REST + Server-Sent Events
FastAPI service (Python 3.14, Pydantic v2)
  auth, papers, graphs, view states, shares, search
        |  in-process background jobs
Pipeline (Python, runs inside the API process)
  parse (GROBID + pypdfium2) -> extract (model selector) -> verify -> layout precompute
        |
Postgres 18 + pgvector     local data folder (PDFs, parsed docs)
```

Why these choices:

- **FastAPI, Pydantic, Next.js, TypeScript.** Esmond's primary stack, so reviews stay fast and the schema stays a single Pydantic source of truth.
- **One WebGL engine for 2D and 3D.** The 3D option is a camera change, not a second renderer. An orthographic camera gives the 2D views, a perspective camera gives 3D, and the scene graph is shared. PixiJS was considered and rejected because it is 2D only. DOM and SVG were rejected because they slow down past a few hundred nodes, and the library atlas will have thousands.
- **Local first.** Paprish runs on one machine for one user until the core idea is proven (`docs/decisions/005-local-first.md`). The pipeline runs as asyncio tasks in the API process, with CPU-heavy parsing in a thread or process pool, so there is no queue, broker or separate worker. Files live in a local data folder. Only Postgres and GROBID run in containers.
- **Postgres with pgvector.** One store for graphs (JSONB), search over node text, and embeddings for later cross-paper features.
- **GROBID, with pypdfium2 beside it.** GROBID gives sentences, sections, references and citation markers, each with its position on the page. pypdfium2 gives page sizes and a plainer parse when GROBID is down. PyMuPDF was rejected because it is AGPL (`docs/decisions/008-ingest-and-extraction.md`).

## 5. Repository layout

Monorepo, pnpm workspaces for the web side and uv for Python.

```
apps/web/                 Next.js (App Router), TypeScript, strict mode
  src/app/                routes; pages that combine features (the paper page) live beside their route
  src/features/           one folder per feature: library, settings, map, reader, chat
    map/canvas/           engine: scene, cameras, picking, LOD, text, edges
    map/views/            mind, layers, argument, citations, stack; each with its layout (Web Worker)
    map/panels/           inspector, key, outline, search palette, view bar
  src/components/         shared UI: dialog, menu, top bar, floating card, math
  src/hooks/, src/stores/, src/lib/   shared hooks, app-wide stores, API client and graph helpers
  src/types/              generated, never edited by hand
apps/api/                 FastAPI, package paprish_api (src layout), one package per domain
packages/pipeline/        job runner and stages: sources, parse, extract (with verify and references), chat
  prompts/                versioned prompt files, one per stage
packages/schema/          papergraph package: graph.py (source of truth), document.py, api.py, export
packages/llm/             paprish_llm: provider-neutral model selector
eval/                     coverage benchmark, golden papers, reports
fixtures/                 sample-papergraph.v2.json and recorded API responses
compose.yaml              postgres+pgvector and grobid, the only containers
```

See `docs/decisions/017-code-layout.md` for the rules between these folders.

## 6. Schema as the contract

`packages/schema/src/papergraph/graph.py` defines PaperGraph v2. Rules the code must keep:

- `graph.py` is the only definition. `make gen` exports JSON Schema and regenerates `apps/web/src/types/papergraph.ts` (json-schema-to-typescript). `make check` fails if the generated file differs from the committed one.
- Every non-synthetic node has at least one `SourceSpan`. Quotes are copied by code from the parsed document using sentence ids. The model never writes a quote.
- The `contains` edges form one tree rooted at `root_id`. Depth is derived with `compute_depths`, never stored.
- Each view picks its own pivot. The mind map centres on the question node, while the depth layers start at the gist.
- Layout and user edits live in `ViewState` and a separate edits table, never inside the PaperGraph. So regenerating a graph never loses a user's work. Edits refer to node ids. When a regenerated graph drops an id, show the edit as "orphaned" rather than discarding it.
- Graphs are versioned per paper (`graph_version`). The newest valid version is served. Old versions are kept.

What v2 fixed from the first draft, each found while building the view mockups:

1. `SourceSpan` stores the verbatim quote (copied by code, never written by the model), plus page, bounding boxes and the parser's sentence ids. Character offsets are optional because they shift between extractors.
2. Grouping nodes ("Limits", "Key terms") are marked synthetic and are the only nodes allowed to have no source span.
3. `evidenced_by` is gone: it was `supports` read backwards.
4. New edge types: `mitigates`, `departs_from`, `compared_with`, `illustrates`.
5. Prior work nodes carry a `Reference` with authors, year, title and venue.
6. Results carry a list of `Metric` objects with unit, dataset, baseline and their own source span, instead of a bare dict of floats.
7. Contributions are marked with `contribution: bool`.
8. `depth` is no longer stored. It is derived from the contains tree, and each view chooses its own pivot node.

## 7. Ingestion and extraction pipeline

Each stage writes its output to storage and emits progress events (stage, percent, message) over SSE to the browser.

1. **Fetch.** From an arXiv id, download the PDF, and the LaTeX source when it exists (cleaner structure and maths). Store it with its sha256 and skip work when the same sha256 already has a graph.
2. **Parse to a DocModel.** GROBID gives sentences, the section tree, references, citation markers and captions, all with bounding boxes. pypdfium2 gives page sizes, and the text when GROBID is unavailable. Every sentence gets a stable id (`s0001`...) with page, section and bboxes. Tables become cell grids where possible.
3. **Section pass (Claude).** For each section, extract candidate nodes and local edges with structured outputs. Every candidate cites the sentence ids it rests on. Send the full DocModel text as a cached prefix, so every section call reuses it.
4. **Synthesis pass (Claude).** With the whole paper (it fits in context) and all candidates: dedupe and merge, write the gist and the question, build the `contains` tree, set importance, mark contributions, and add cross-section edges.
5. **References pass.** Turn GROBID references into prior_work nodes with a full `Reference`. Classify each citing sentence as builds_on, departs_from, compared_with or background, then keep only the references the paper actually relies on (importance threshold).
6. **Verify pass.** Code checks come first: sentence ids exist, the quote is copied exactly, and every metric value appears in its cited sentence or table cell. Then a Claude judge scores whether each quote supports its label (`support`). Set `status`: verified, partial or failed. Failed nodes are kept but hidden by default.
7. **Validate and store.** `PaperGraph.model_validate`. If it fails, retry the synthesis pass once with the validation errors attached. If it still fails, mark the job failed and keep the artifacts for debugging.
8. **Layout precompute.** Run the default 2D layout for each view in a worker and store it as the default ViewState, so the first paint needs no layout work.

### Using Claude for stages 3, 4, 5 and 6

Before writing any code that calls the API, load the official claude-api skill or read the current docs. Do not code from memory, because the API changed a lot in 2025 and 2026. Points that matter for this pipeline, current as of December 2026:

- Model: every stage goes through the model selector in `packages/llm` (`docs/decisions/004-model-selection.md`). The default is the local `qwen4:35b-a3b` on `http://ollama-server.home:11434/v1`; any stage can be pointed at another provider with `PAPRISH_LLM_STAGES__<STAGE>__MODEL=provider:model`. The rest of this list applies when a stage runs on Claude, where `claude-opus-5-5` is the model to use. Do not swap in a cheaper Claude model to save money unless Esmond decides to after measuring cost per paper. Set `output_config.effort` explicitly, because the default on this model is `medium`: use `high` for the synthesis pass and test `medium` against `low` for the section and verify passes. Thinking cannot be turned off on this model. Use adaptive thinking.
- Use the official `anthropic` Python SDK. Use structured outputs (`client.messages.parse()` or `output_config.format`) with Pydantic models built for each stage (a smaller "candidate" schema, not the whole PaperGraph).
- The API's own citations feature cannot be combined with structured outputs. That is one more reason to cite by sentence id in the structured output and copy quotes in code.
- Long outputs: stream and use `get_final_message()`.
- Put the DocModel text first and keep it byte-identical across calls, so prompt caching works. Check `usage.cache_read_input_tokens`.
- Use Message Batches for the verify judge when latency does not matter. It costs half as much.
- Check `stop_reason` before reading content. Handle `refusal` and enable the server-side fallback the docs describe for this model.
- Prompts live in `packages/pipeline/prompts/` with a version string written into `Provenance.prompt_version`.
- Tests never call the live API. Record responses once into `fixtures/` and replay them.
- Any run that spends API money (eval sweeps, batch regeneration) needs Esmond's go-ahead first, with an estimated cost.

## 8. Measuring "90 to 100 percent understanding"

This is the product's core claim, so it needs a number, tracked from M4 on.

- **Coverage score.** For each paper in a benchmark set, generate 30 to 50 questions from the full text across gist, method, numbers, limits and relations to prior work. For a golden set of 20 papers, a person reviews the questions. An answering model gets only the PaperGraph rendered as an outline and answers every question. Coverage = graph-only accuracy divided by full-text accuracy. Target: 0.90 or higher on the golden set before launch.
- **Faithfulness.** Share of shown nodes with status verified (target 95 percent or more). Rate of claims a person marks as unsupported in spot checks (target below 1 percent).
- **Glance budget.** Words visible at depth 1 (target 150 or fewer) and time to read the gist in user tests.
- Report every pipeline change against these numbers in `eval/reports/`. A change that lowers coverage or faithfulness does not merge.

## 9. Canvas engine

### Rendering

- three.js through react-three-fiber. WebGL2, one scene per open paper.
- Nodes: topics sized to their measured text, drawn with one instanced mesh and a custom shader (filled boxes, underlined subtopics, badges). Text with troika-three-text (SDF), batched per font, so labels stay sharp at any zoom.
- Edges: tree links are tapered ribbons in one triangle mesh; relations are one batched line geometry with dash patterns per edge type done in the shader. Curves are cubic Béziers in 2D and arcs in 3D.
- Picking: a CPU grid over card rects in 2D (decision 006). It must stay under 2 ms on 2,000 nodes.
- DOM overlay for anything rich or editable: inspector, hover preview, search palette, context menus. The canvas never draws paragraphs of body text.
- Layout runs in a Web Worker: a custom two-sided tidy tree for the mind map (decision 006), elkjs for layered graphs (argument graph), d3-force-3d for force layouts and 3D, and a custom lane layout for the citation view. Animate between layouts with position tweens.

### Cameras and the 3D option

- 2D uses an orthographic camera looking down the z axis. Pan and zoom move that camera.
- The 3D toggle (button and key `3`) tweens to a perspective camera over 500 ms. The scene stays the same. Each view gets z values:
  - Mind map: depth becomes z, so the tree becomes a cone you can orbit.
  - Depth stack (new 3D view): each depth level is a translucent plane. The gist floats on top, and source sentences sit on the bottom plane. Contains edges become vertical threads between the planes. Scrolling dives the camera down through the layers. This is the 3D form of semantic zoom and the signature view of the product.
  - Argument graph: a 3D force layout. Evidence settles at the bottom and the thesis at the top.
  - Citation context: time on the x axis, theme lanes on y, and the paper's own nodes on a raised plane above the prior work.
- 3D controls: orbit (right-drag, or two-finger rotate), pan (middle-drag or shift-drag), dolly (wheel or pinch), double-click to fly to a node, `R` to reset. Labels are billboards that always face the camera.
- 3D is for viewing and exploring. Rearranging nodes and editing happen in 2D. If the user drags in 3D, show a hint to switch to 2D.

### Interaction (all views)

- Pan: drag on empty space, two-finger trackpad scroll, or space and drag. Zoom: wheel or pinch toward the pointer. Keys `+`, `-` and `0` (fit).
- Two zoom tiers (decision 007): the map, where every topic shows its full title, and below zoom 0.42 an overview with 13 px labels for the centre, main topics and importance 0.8 and above. Summaries and source quotes live in the hover card and the details drawer, not inside topics.
- Select: click. Shift-click adds to the selection. Esc clears. Selection, filters and search are global and survive switching views. When the view changes, the camera flies to the selected node.
- Focus: selecting a node dims everything except its neighbours (30 percent opacity) and highlights the path to the pivot.
- Hover: a preview card after 300 ms.
- Expand and collapse: clicking a closed topic opens it and frames it with its children. A count badge shows what is inside and opens the branch; a minus badge on a selected or hovered open branch closes it. Double-click closes an open topic.
- Rearrange (2D): drag a node to pin it there. Pins save to ViewState. A "Tidy" button runs the layout again around the pins.
- Search palette (Cmd or Ctrl and K): fuzzy search over labels, summaries and quotes, and flies to the result.
- Filters: importance threshold, node types, hide unverified, contributions only, theme lanes.
- Zoom controls bottom right (in, out, whole map). Breadcrumbs bottom left show the path from the centre to the selection. A minimap may join them later.
- Keyboard: in the mind map, arrow keys go toward the centre (parent), away from it (nearest child) and between siblings; other views move along edges. Space opens or closes a topic, Tab cycles through nodes by importance, Enter moves focus into the details, `/` or Ctrl K opens search, `1` to `5` switch views.
- Reader split: the PDF opens beside the canvas with every span drawn as a highlight from its bboxes. Clicking a highlight selects the node. Selecting a node scrolls the PDF to its span.

### Performance budgets

- 60 fps pan and zoom in 2D with 2,000 nodes and 5,000 edges on a mid-range laptop. 30 fps or better in 3D.
- First meaningful paint of a cached paper's graph under 1.5 s on a fast connection.
- Worker layout under 500 ms for 300 nodes.
- Include a synthetic graph generator (seeded, 100 to 5,000 nodes; `apps/web/src/lib/synthetic.ts`) and track the budgets with a headless benchmark run by `make bench`.

### Accessibility

- A canvas is invisible to screen readers. So the DOM keeps a mirrored outline (the depth-layers tree) that is always in the accessibility tree and moves focus with the canvas selection. It is visually a drawer; when closed it stays in the accessibility tree, visually hidden.
- An ARIA live region announces the selection ("Result, 28.4 BLEU English to German, verified").
- Full keyboard use. WCAG AA contrast. `prefers-reduced-motion` turns camera flights into cuts.

## 10. Views in v1

Use `mockup.html` as the reference for content and behaviour. It was hand-coded in DOM. Rebuild it on the canvas engine rather than porting it.

| View             | Pivot         | Shows                                                                                                              | Layout                                                                             |
| ---------------- | ------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Mind map         | gist          | branches (question, claims, method, results, limits, key terms) and their children                                 | two-sided logic chart, sides balanced by subtree size (decision 007)               |
| Depth layers     | gist          | the contains tree, opened level by level, ending at the source quotes                                              | indented tree on canvas. The DOM outline doubles as its accessible form            |
| Argument graph   | gist (thesis) | claims, methods, results and limitations, joined by supports, contradicts, mitigates and builds_on                 | layered left to right: evidence, mechanisms, claims, thesis. Arrows show direction |
| Citation context | the paper     | prior work in theme lanes by year, tagged builds on, departs from or compared with, plus the paper's contributions | lanes with a time axis                                                             |
| Reader           | none          | PDF with highlights                                                                                                | pdf.js                                                                             |

Inspector (DOM drawer on the right that opens with a selection and closes with Esc; a bottom sheet on mobile) shows: type, label, summary, importance bar, verification status with its note, metrics with units and baselines, the source quote with page, section and figure, connections grouped by edge type (clickable), the views the node appears in, and an "Open in PDF" button.

## 11. Design system

Esmond's taste, which applies everywhere:

The visual language takes its cues from OpenCode's brand system (Anomaly), adapted to Paprish's own accent and type. Rationale in `docs/decisions/003-design-language.md`.

- One neutral grey scale of 11 steps, each with one job, the same in light and dark. No warm or tinted greys. Pages are off-white or off-black, never pure.
- One accent, cobalt `#1240e0` (`#7d97ff` in dark mode), for links, focus rings, selection and open states only. No large accent fills. The one other use of hue is the muted colour per mind-map branch (decision 007), limited to the map's structure and the small dots that match it in the DOM.
- No shadows. No gradients. Square corners everywhere; only dots, pills and avatars are round. Hairline dividers (step 5) instead of boxes where possible.
- Type: IBM Plex Mono 400 for headings, titles, labels and numbers, never bold. Labels and eyebrows are uppercase mono at 13 px with light letter spacing. Inter for body and UI text, 16 px. Source Serif 4 only for verbatim quotes from the paper, so source text always reads as source text. Nothing smaller than 13 px.
- Copy: statements, not rhetorical questions. No colons in headings, buttons or captions. No emojis anywhere in the product. No em dashes in UI copy or docs.

Tokens (light / dark):

| Step | Token         | Job                                   | Light     | Dark      |
| ---- | ------------- | ------------------------------------- | --------- | --------- |
| 1    | `page`        | Page background                       | `#fbfbfb` | `#0c0c0c` |
| 2    | `surface`     | Cards, panels, popovers, canvas nodes | `#ffffff` | `#161616` |
| 3    | `subtle`      | Inline code, search fields, bands     | `#f5f5f5` | `#1a1a1a` |
| 4    | `hover`       | Hover fill, chips, selected tab       | `#eeeeee` | `#242424` |
| 5    | `line`        | Borders and dividers                  | `#e0e0e0` | `#2e2e2e` |
| 6    | `line-strong` | Strong borders, decoration            | `#d2d2d2` | `#4b4b4b` |
| 7    | `icon`        | Meaningful icons, disabled text       | `#888888` | `#6a6a6a` |
| 8    | `muted`       | Captions, labels, meta                | `#6b6b6b` | `#8f8f8f` |
| 9    | `body`        | Body text                             | `#5c5c5c` | `#aeaeae` |
| 10   | `emphasis`    | Emphasis text                         | `#3a3a3a` | `#dbdbdb` |
| 11   | `ink`         | Headings, strong text, primary button | `#161616` | `#fafafa` |
|      | `accent`      | Links, focus, selection               | `#1240e0` | `#7d97ff` |
|      | `accent-pale` | Pale fill for gist and question nodes | `#eef2ff` | `#141b38` |

Steps 5 and 6 are never used for text. The primary button is ink (step 11) with page (step 1) text.

Encoding on the canvas, never by colour alone:

- **Role and branch (mind map):** the centre is a filled ink topic, main topics are filled with their branch colour, subtopics are text on a branch-coloured underline. Branch lines taper from the centre outward. Canvas topics have rounded corners; the DOM stays square. Node type is in the hover card, the drawer and the screen reader text.
- **Selected:** an accent ring. **Unverified or partial:** a dashed border or underline. **Contribution:** a small accent dot. **Closed topic:** a numbered badge. **Importance:** label priority in the overview.
- **Edges:** supports is solid, contradicts is dashed, mitigates is dash-dot, builds_on is thin, departs_from is dashed and thin, compared_with is dotted, contains is a light line. The selected node's edges turn accent.
- **Motion:** 150 to 200 ms for UI state changes and 400 to 600 ms for camera flights, ease in-out. Reduced motion is respected.

## 12. API (v1)

| Method and path                           | Purpose                                                          |
| ----------------------------------------- | ---------------------------------------------------------------- |
| `POST /papers`                            | Upload a PDF (multipart). Returns the paper and its `job_id`.    |
| `POST /papers/arxiv`                      | Add a paper from an arXiv id or any abs, pdf or html link.       |
| `GET /papers?q=`                          | The user's library, searchable.                                  |
| `GET`, `PATCH` and `DELETE /papers/{id}`  | Metadata and status; rename; remove.                             |
| `GET /papers/{id}/events`                 | SSE progress: stage, percent, message. Ends with done or failed. |
| `POST /papers/{id}/retry`                 | Continue a failed paper from its last finished stage.            |
| `POST /papers/{id}/extract`               | Build a new map version; earlier versions are kept.              |
| `POST /papers/{id}/cancel`                | Stop the running job. A paper that has a map keeps it.           |
| `GET /papers/{id}/versions`               | Stored map versions.                                             |
| `GET /status`, `PUT /settings/model`      | Which services answer, and the model that builds maps.           |
| `GET` and `POST /papers/{id}/terms`       | Key terms with meanings; find them again.                        |
| `GET /papers/{id}/pdf`                    | The PDF file.                                                    |
| `GET /papers/{id}/document`               | The DocModel: sentences, sections and references with boxes.     |
| `GET /papers/{id}/graph?version=`         | PaperGraph v2 (latest by default).                               |
| `/papers/{id}/annotations`                | The reader's own highlights and notes: list, add, edit, delete.  |
| `GET` and `PUT /papers/{id}/views/{view}` | The user's ViewState.                                            |
| `POST /papers/{id}/share`                 | Not built (M7). Creates or revokes a read-only share link.       |
| `GET /search?q=`                          | Not built. Full-text and vector search over the user's nodes.    |

Errors use RFC 7807 problem JSON. Every route has typed Pydantic request and response models, so the OpenAPI spec is complete and the frontend client can be generated from it.

Tables today: `papers` (sha256 unique), `documents` (DocModel JSON), `graphs` (paper_id, version, graph JSONB, model, created_at), `annotations`, `view_states`. Later, when a feature needs them: `graph_nodes` (denormalised for search and embeddings, pgvector), `user_edits`, and with accounts `users` and `shares`.

## 13. Quality bar and engineering rules

- Python: ruff, mypy in strict mode, pytest. TypeScript: strict mode (TypeScript 7), Biome for lint and format, vitest, Playwright. `make check` runs everything, and lefthook runs the fast checks on commit.
- Every pipeline stage has unit tests on recorded fixtures. Schema validators have tests for each rule, including the failure cases.
- Playwright visual tests render each view from `sample-papergraph.v2.json` in both themes and at 400 px, 720 px and 1440 px widths.
- Use feature branches and small PRs. Esmond reviews and merges. Each PR description says what changed in plain words, with before and after notes for anything visible, and why the change was made.
- Explain the reasoning behind non-obvious choices in the PR or in a short `docs/decisions/NNN-title.md` record.
- Never commit secrets. The API key lives in the environment (`ANTHROPIC_API_KEY`), and `.env` stays git-ignored.
- Copyright: store user-uploaded PDFs privately per user. Share links show the graph and short quotes, not the PDF, unless the paper is open access.

## 14. Milestones

Each milestone ends with a demo Esmond can click through, and the acceptance checks pass in `make check`.

| #   | Milestone                              | Accepted when                                                                                                                                                                               |
| --- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M0  | Repo, infra, schema pipeline           | `make up` starts Postgres and GROBID, `make dev` runs API and web. `make check` exports JSON Schema and TS types and fails on drift. The fixture validates in Python and type-checks in TS. |
| M1  | Canvas engine and Mind map in 2D       | Fixture renders. Pan, zoom, select, focus, semantic zoom tiers, inspector and the DOM outline all work. The perf benchmark passes at 2,000 nodes.                                           |
| M2  | The other three 2D views               | Depth layers, Argument graph and Citation context render the fixture. Selection and filters carry across views. Visual tests pass in both themes.                                           |
| M3  | Ingest and Reader                      | PDF or arXiv id in, DocModel out, with sentence ids and bboxes. The reader highlights spans and syncs selection both ways.                                                                  |
| M4  | Extraction and verify with Claude      | Five real papers produce valid v2 graphs end to end, with SSE progress. The coverage eval runs (with Esmond's go-ahead on cost) and reports a baseline.                                     |
| M5  | Quality loop                           | Coverage reaches 0.85 or more on the golden set, then 0.90 or more. Faithfulness is 95 percent verified or better.                                                                          |
| M6  | 3D mode and the Depth stack view       | Camera tween, orbit controls, depth stack dive. 30 fps at 2,000 nodes.                                                                                                                      |
| M7  | Accounts, library, share links, deploy | Deferred until the core idea is proven locally (decision 005). Then: sign in, library, private share links, hosting.                                                                        |

## 15. Open decisions for Esmond

1. ~~Product name~~ Decided: Paprish. Domain still open.
2. Auth provider. Recommendation: Clerk, for speed to a polished sign-in. Auth.js if he prefers to own it.
3. API and worker hosting (Fly.io, Railway or a VPS). GROBID needs about 4 GB RAM.
4. Pricing model and free-tier limits (decides the cost per paper the pipeline must hit).
5. Which document profile comes after research papers.

## 16. How the agent should work

- Start at M0, then go in order. Do not start M4 before M3's DocModel has sentence ids, because everything downstream depends on them.
- Before each milestone, write a short plan in the PR, covering approach, risks and what is out of scope.
- When the spec is unclear, pick the reasonable default, say which one you picked in the PR, and keep going. Ask Esmond only when the answer changes the product, costs money, or cannot be undone.
- Keep `SPEC.md` up to date when a decision changes it, in the same PR.

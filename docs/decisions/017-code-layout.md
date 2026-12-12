# 017: Code layout by feature and domain

## Decision

The code is grouped by what it is for, not by what kind of file it is. Code used by one feature lives in that feature's folder. Code used by more than one moves to a shared folder. Imports only point down the layers below, and a test fails when one points the wrong way.

**Web (`apps/web/src`)**, after Bulletproof React's feature folders:

- `app/` holds the routes and stays thin. A page that combines several features sits beside its route: the paper page (`app/p/[id]/`) puts the map, the PDF reader, the chat and the library's paper actions in one dockable layout.
- `features/<name>/` holds one feature each: `library`, `settings`, `map`, `reader` and `chat`. `map` holds the whole canvas: the WebGL engine (`canvas/`), the five layouts (`views/`), the panels around the map (`panels/`) and the map's store.
- `components/`, `hooks/`, `stores/`, `lib/`, `types/` and `testing/` are shared. `stores/` holds state that more than one feature reads: the theme, and the questions the map and the reader send to the chat (`ask.ts`).
- A feature imports shared code and itself, never another feature. Shared code imports only shared code. `app/` may import anything. `src/layers.test.ts` checks every file.
- Unit tests sit beside the code they test as `*.test.ts`. Browser tests and the benchmark stay in `tests/`.

**API (`apps/api/src/paprish_api`)**, after the domain-package layout common in FastAPI projects:

- One package per domain: `papers`, `maps`, `annotations`, `folders`, `chat`, `zotero` and `settings`. Each has `router.py` for its routes and, when it owns tables, `store.py` for its SQL. Work bigger than a route lives in a service beside it: `papers/library.py` (jobs), `zotero/importer.py`, `settings/status.py`.
- `stores.py` bundles every domain's store over one pool. `deps.py` holds the dependencies every router uses: the library, the stores, and the paper a path names (404 before a stream starts). `db.py` opens the pool. `ops.py` answers health checks. `main.py` only wires routers and the lifespan.
- Services raise domain errors (`ZoteroError`, `ArxivError`, `PdfError`) and routers turn them into HTTP statuses.

**Python packages** keep their order: `papergraph` (schema) depends on nothing of ours, `paprish_llm` on nothing of ours, `paprish_pipeline` on those two, and the API on all three. Inside the pipeline, modules are grouped by stage: `sources/` (arXiv, Zotero), `parse/` (GROBID, pdfium, TEI), `extract/` (spans, graph building, terms, anchoring), `chat.py`, and `prompts/` with one loader. The schema package names its modules after what they hold: `graph.py`, `document.py`, `api.py`, and `base.py` for what they share. `apps/api/tests/test_layers.py` checks the package order, that only `main.py` includes routers, and that stores touch nothing but the database.

## Why not

- **Folders by file type** (`ui/`, `state/`, `routes.py`, `store.py`). This was the first layout. A change to one feature touched four folders, and a 400-line store and a 300-line route file collected every domain.
- **Feature-Sliced Design.** Its six layers (app, pages, widgets, features, entities, shared) are more than an app of this size needs, and its `pages` layer collides with Next.js routing.
- **A feature for the paper page.** It would import four other features. Composing them at the route keeps the rule simple: features never import features.
- **Barrel `index.ts` files per feature.** They hide where a name comes from and slow down tree shaking; imports name the file.
- **An import-linting dependency.** The rules fit in two short tests that need no extra package.

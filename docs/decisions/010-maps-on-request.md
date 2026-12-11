# 010: Maps on request

Date: 11 December 2026. Status: built.

Esmond wants to import a whole Zotero library. If every added paper went straight to the model, an import of hundreds of papers would keep the local model busy for days. So adding a paper and building its map are now separate steps.

## Choice

- Adding a paper, by upload or arXiv link, downloads and parses it, then stops. The paper is ready to read in seconds: highlights, notes, find, citations and key terms (its own click, the Terms tab) all work without a map.
- "Build the map" is a click: in the map pane of a paper that has none, and in the paper's menu in the library. Building again makes a new version and keeps the old ones, as before.
- The library marks papers with "No map yet". Choose several, or all of them, and build their maps in one go. They run one after another, because the local model handles one request at a time well.
- Settings has "Build the map as soon as a paper is added", off by default, for anyone who prefers the old behaviour.
- The sample paper keeps its hand-built map and cannot be rebuilt.

## Details

- A paper with no map stays `ready`, with no graph version; there is no extra status. The UI reads "no map yet" from that (`needsMap` in `lib/api.ts`).
- Stopping a map build leaves a parsed paper readable (`ready`). Only a paper stopped before parsing finished is `failed`.
- Retry reruns whatever failed: a paper that failed after parsing failed while building its map, so retry builds the map.
- After an API restart, papers interrupted while extracting or verifying resume their map; papers interrupted earlier resume only fetching and parsing.
- `POST /papers/{id}/extract` builds a map, the first or a new version. `POST /papers/build` queues several. `PUT /settings/auto-map` stores the setting.

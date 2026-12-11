# Paper summarizer handoff pack

Everything an engineering agent needs to build the paper summarizer as a professional app. The app turns a research paper into an interactive map on a pan-and-zoom canvas, with an optional 3D mode.

## Read in this order

1. `SPEC.md`: the build spec covering product, architecture, pipeline, canvas and 3D engine, design system, API, milestones and roadmap.
2. `schema.py`: PaperGraph schema v2, the contract between all parts. Run `python3 schema.py sample-papergraph.v2.json` to validate a graph. Run `python3 schema.py` with no argument to print the JSON Schema.
3. `sample-papergraph.v2.json`: a hand-built graph of "Attention Is All You Need" to build the views against before the pipeline exists.
4. `mockup.html`: open it in a browser. It is a DOM mockup of the four views, for reference only. The real app draws them on a WebGL canvas.
5. `papergraph.schema.json`: the exported JSON Schema, used to generate TypeScript types.

## Kickoff prompt

Paste this into the agent on the new account, together with the files in this folder:

```
You are building a professional web app that turns research papers into
interactive, verifiable visual maps. The full brief is in SPEC.md. Read all
of it before writing code.

Ground rules:
- schema.py (PaperGraph v2) is the single source of truth for the data
  model. Generate JSON Schema and TypeScript types from it; never hand-edit
  the generated types.
- Build the views against sample-papergraph.v2.json first. mockup.html shows
  the intended views and behaviour, but rebuild them on the WebGL canvas
  engine described in SPEC.md section 9 rather than porting the DOM code.
- Before writing any code that calls the Claude API, read the current
  Anthropic docs (or load the claude-api skill if you have it). Use model
  claude-opus-5-5 and follow SPEC.md section 7.
- Ask me before running anything that spends money (API eval sweeps, batch
  jobs, paid services) and give an estimated cost first.
- Work milestone by milestone, starting at M0. Small PRs with plain-language
  descriptions that explain why, not only what. I review and merge.
- When the spec is unclear, pick a sensible default, say which in the PR,
  and keep going. Ask me only when the answer changes the product, costs
  money, or cannot be undone.
- Style: no emojis and no em dashes anywhere, in code comments, docs or UI
  copy.

Start with M0: set up the monorepo and docker-compose infra, wire the schema
export into CI, and show the sample graph validating in Python and
type-checking in TypeScript. Before you write code, reply with your plan for
M0 and M1.
```

## Open decisions (owner: Esmond)

Product name, auth provider, hosting, pricing, and which document profile comes after papers. Details are in SPEC.md section 15.

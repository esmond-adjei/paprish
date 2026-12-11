# 006: Canvas engine and the 2D mind map (M1)

Date: 11 December 2026. Status: decided. The tiers, the pivot and the card look were replaced by decision 007.

M1 follows SPEC section 9 with the changes below. Each one was measured or tested on the Intel Arrow Lake integrated GPU (ANGLE on Vulkan) in Chrome 159.

## What changed from the spec, and why

| Spec says                          | Built                                                                     | Why                                                                                                                                                                                                                        |
| ---------------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| elkjs lays out the mind map        | A custom two-sided tidy tree (`src/views/mind/layout.ts`) in a Web Worker | A mind map grows both ways from the pivot, balanced by subtree size. ELK's tree algorithm grows one way. Ours is about 150 lines and lays out 2,000 nodes in under 100 ms. elkjs is still the plan for the argument graph. |
| Layout code in `src/layout/`       | Each view keeps its layout beside it (`src/views/mind/`)                  | Each layout belongs to one view, and the worker imports only what it needs.                                                                                                                                                |
| One line geometry per edge type    | One `LineSegments` for all edges, with the dash style per vertex          | One draw call for edges. Dash patterns are in screen pixels, so they look the same at every zoom.                                                                                                                          |
| GPU picking or a BVH raycast       | A uniform grid over card rects, on the CPU                                | Cards are axis-aligned rectangles in 2D. A lookup reads one grid cell. 1,000 lookups on 2,000 nodes take well under 2 ms in total.                                                                                         |
| Rounded-rectangle cards            | Square cards                                                              | Design language (decision 003).                                                                                                                                                                                            |
| Synthetic generator in `fixtures/` | `apps/web/src/lib/synthetic.ts`                                           | The page (`/?synthetic=2000`) and the benchmark import it. `fixtures/` holds data, not code.                                                                                                                               |

## Rendering

- React owns state and the DOM; a plain `Engine` class owns the GPU objects. React Three Fiber hosts the scene, and the frame loop renders only when something changes.
- Nodes: one instanced mesh, with a shader that draws the fill, the border (dashed for partial or unverified), a heavy top rule for results and the contribution dot. At the far tier the same instances draw round dots, sized by importance, at a fixed size on screen.
- Far-tier labels are decluttered: the most important are placed first, and a label is dropped if it would cover another label or another node's dot.
- Text: troika `BatchedText`, one batch per font (Inter 400 and 500, IBM Plex Mono, Source Serif 4), so text costs four draw calls. Text is culled to the viewport and the zoom tier. Wrapping and ellipses use widths measured by a 2D canvas with the same font files, so they match what troika draws.
- Semantic zoom tiers by camera zoom: far below 0.45 (dots, labels for importance 0.8 and up), mid up to 1.6 (all labels), near up to 3.2 (label and summary), close above that (adds the source quote in serif). Label sizes step with zoom so on-screen text never goes below 13 px.
- Colours come from the same CSS tokens as the DOM, so the theme switch repaints both.

## Mind map rules

- The pivot is the question node. Its branches are the gist's other children. Prior work is left out, because it belongs to the citation view.
- Two layers below the pivot start open. Deeper subtrees start collapsed with a "+N" badge, and double-click or Space toggles them.
- Failed nodes are hidden by default. "Show failed" in the toolbar brings them back.
- The hover preview appears only at the far and mid tiers, where the card is too small to read, and never for the selected node.

## Input

- Drag pans. Ctrl or pinch zooms, and so does a mouse wheel (whole-line or large integer deltas). Two-finger trackpad scroll pans.
- With the canvas focused: arrows step to the best neighbour in that direction (tree parent, children, siblings or relations), Tab and Shift-Tab walk by importance and let focus leave at either end, Enter focuses the inspector, Space expands or collapses, and `+`, `-` and `0` zoom.
- The outline is an ARIA tree of the contains tree, with a roving tabindex. It follows the selection and can reveal and fly to nodes that are collapsed in the map.

## Measured (`make bench`, production build, headless Chrome on the real GPU)

2,000 nodes on screen and 5,100 edges, with every relation drawn:

| Scenario                   | fps | p95 frame | worst frame |
| -------------------------- | --- | --------- | ----------- |
| Pan at the label tier      | 60  | 16.7 ms   | 16.8 ms     |
| Pan at the overview tier   | 60  | 16.8 ms   | 16.8 ms     |
| Zoom from overview to near | 60  | 16.8 ms   | 16.8 ms     |
| Pan at the summary tier    | 60  | 16.7 ms   | 16.8 ms     |

The display runs at 60 Hz, so these numbers are capped by vsync. They show the budget is met, not how much headroom is left.

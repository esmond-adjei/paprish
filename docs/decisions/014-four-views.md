# 014: Layers, argument and citation views

Date: 12 December 2026. Status: built (milestone M2).

The map now draws the paper four ways, switched from the bar at the top of the map or with keys 1 to 4. The choice is remembered.

## The views

- **Mind map**: unchanged.
- **Layers**: the whole contains tree as an indented outline from the main claim down, prior work included. Main points, Details and Sources open it level by level; Sources adds each topic's source sentence under it, with its page.
- **Argument**: up to five columns read left to right as the paper argues, Question, Methods, Evidence, Claims and Thesis, joined by every supports, contradicts, mitigates, builds on and illustrates relation, with arrows. Topics that take part in no argument are left out, unless almost nothing is connected.
- **Citations**: prior work in theme lanes along a year axis, under a row of the paper's own contributions and the topics that build on, depart from or compare with that work. Arrows run from the paper to the work; the line style says which relation it is.

## Shared behaviour

- Every view produces the same layout shape, so one engine draws all four. Selection, search, the details panel, the hover card and the outline work everywhere.
- Switching views moves each topic from its old place to its new one, and the camera follows the selected topic. When the selected topic is not part of a view, the view says so.
- Layers and the mind map share which topics are open, so opening a branch in one opens it in the other.
- In views that draw every relation, the lines pass behind topics. Links between topics in one column loop out to the side, and citation links run top to bottom.
- Arrow keys in the mind map keep their tree meaning; in the other views they move to the nearest topic in that direction.

## Deviations from the brief

- **No elkjs for the argument graph.** The brief planned elkjs for layered graphs. The argument graph has fixed columns given by topic type, so only the order within each column is left to decide. A few barycentre sweeps, about 30 lines, do that well and add nothing to download.
- **Main-thread layouts.** The three new layouts are linear in the number of topics and take under 30 ms for 2,000 topics, so they run on the main thread, where text can be measured exactly. The mind map keeps its Web Worker.
- **Keys 1 to 4, not 1 to 5.** The reader is a panel of its own now, not a view of the map.

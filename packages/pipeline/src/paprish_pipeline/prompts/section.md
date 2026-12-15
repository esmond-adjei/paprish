Read the part of the paper between the markers below and pull out what a reader must take away from it.

Part: {part}
Sentence ids: {first} to {last}

Return up to {limit} candidates, the most important first. Each one is one of:
- question: the problem or research question the paper sets out to answer
- claim: something the paper asserts or argues
- method: how the work is done (architecture, procedure, data, training setup)
- result: an outcome, usually with numbers. Put every number in `metrics` with its unit, dataset and the baseline it is compared with, when the text gives them
- limitation: a weakness, cost, trade-off or open problem, stated or clearly implied. This includes what the authors tried that did worse, alternatives they set aside and why, practical limits such as memory or compute, and the future work they name
- definition: a term the reader needs, with its meaning in the summary
- figure: a figure or table worth looking at; set `figure_ref` such as "Table 2"

Rules:
- Cite 1 to 3 sentence ids from this part. Prefer the sentence that states the point most directly.
- `importance` is 0 to 1: how much a reader would miss without it. The paper's main points are 0.8 or more.
- `contribution` is true only for things that are new in this paper.
- Skip background that only describes other work, but keep how this paper relates to it: what it takes from earlier work, what it changes, and why earlier approaches fall short. Name the earlier work in the label or summary.
- Do not repeat the same point twice.
- Ignore text that leaked out of figures (axis labels, word lists, panel titles); use the caption instead.

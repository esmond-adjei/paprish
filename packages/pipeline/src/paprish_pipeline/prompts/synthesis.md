Below are candidate points pulled from each part of the paper, with ids like c07. Build the map.

{candidates}

Do all of this:
1. `gist`: the paper's main claim in one plain sentence as the label, a two sentence summary, and the 1 to 3 sentence ids that state it best (usually in the abstract).
2. `question`: the problem the paper answers, phrased as a question, with its sentence ids.
3. `branches`: a short label for each branch. Name the branch and say what it holds, like "Method: the Transformer" or "Limits and trade-offs".
4. `placements`: put every candidate worth keeping under a branch key (`claims`, `method`, `results`, `limitations`, `definitions`) or under another candidate id when it is a detail of that candidate. Keep the tree at most three levels deep under a branch. Set `importance` (0 to 1) for the whole paper, not just its section, and `contribution` for what is new here.
5. `merges`: each idea appears once in the map. Papers repeat their main claim and headline result in the abstract, introduction, results and conclusion; when candidates make the same point, keep the clearest one and list the others to drop. Expect several merges.
6. `relations`: 4 to 12 links that cross the tree. `supports` (evidence to the claim it backs), `contradicts`, `mitigates` (a choice that softens a limitation), `builds_on` (a later point that depends on an earlier one), `illustrates` (a figure to what it shows). Give a one-line rationale. Only add a relation the paper itself makes.

Aim for 30 to 50 placed points in total. Keep limitations and points about how the paper differs from earlier work, even when they are minor. Leave out candidates that are trivial, off topic, or only describe how a figure is drawn, by not placing them. Use candidate ids exactly as given, such as c07.

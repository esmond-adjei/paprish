Below are candidate points pulled from each part of the paper, with ids like c07. Build the map.

{candidates}

Do all of this:
1. `gist`: the paper's main claim in one plain sentence as the label, a two sentence summary, and the 1 to 3 sentence ids that state it best (usually in the abstract).
2. `question`: the problem the paper answers, phrased as a question, with its sentence ids.
3. `topics`: the named groups that give the map its shape, with ids `t1`, `t2` and so on. Shape the map the way a careful person would draw it by hand for this one paper. A topic whose `parent` is `root` is a main branch; a topic whose `parent` is another topic sits inside it.
   - Use as many main branches as the paper has main parts: 3 or 4 for a short, focused paper, up to 10 for a survey. Name them after what this paper is about, like "Attention replaces recurrence" or "Training on eight GPUs", not after generic parts like "Method" or "Results". Keep labels to 2 to 6 words.
   - Keep limitations, and terms the reader needs, easy to find: give them a branch of their own or put them with the part they belong to, whichever suits the paper.
   - Let branches differ. A rich part can have topics inside topics while a small one holds two points. Split a topic that would hold more than about 7 points directly. Never make a topic for a single point.
4. `placements`: put every candidate worth keeping under a topic id, or under another candidate id when it is a detail of that candidate. Counting the main claim as level 1 and the main branches as level 2, nothing may sit below level 5, and most of the map should need fewer. Set `importance` (0 to 1) for the whole paper, not just its section, and `contribution` for what is new here.
5. `merges`: each idea appears once in the map. Papers repeat their main claim and headline result in the abstract, introduction, results and conclusion; when candidates make the same point, keep the clearest one and list the others to drop. Expect several merges.
6. `relations`: 4 to 12 links that cross the tree. `supports` (evidence to the claim it backs), `contradicts`, `mitigates` (a choice that softens a limitation), `builds_on` (a later point that depends on an earlier one), `illustrates` (a figure to what it shows). Give a one-line rationale. Only add a relation the paper itself makes.

Aim for {low} to {high} placed points in total. Keep limitations and points about how the paper differs from earlier work, even when they are minor. Leave out candidates that are trivial, off topic, or only describe how a figure is drawn, by not placing them. Use candidate ids exactly as given, such as c07.

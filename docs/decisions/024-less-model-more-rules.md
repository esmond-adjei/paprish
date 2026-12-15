# 024: Less model, more rules

Date: 13 December 2026. Status: glossary, cited works and checks built; the rest proposed.

Esmond asked to make Paprish depend less on the language model wherever code can do the work as well, and faster. Three stages came first: the glossary, the cited works, and checking map points. The other ideas are written down at the end, to build next.

Every rule was measured against the maps and glossaries the local model had already built for the library: 21 papers, 6 maps, 7 glossaries. The model's output is not ground truth, so agreement is a guide, and the disagreements were read one by one.

## Glossary: rules first, the model adds the rest

- `rules/glossary.py` finds terms with no model, in 20 to 250 ms a paper:
  - abbreviations, by the Schwartz-Hearst algorithm;
  - terms the paper defines ("we define X as", "X refers to", "we call this X");
  - datasets and benchmarks;
  - technical section headings;
  - names the paper keeps using and describes.
- Every meaning is the paper's own sentence, so it cannot misstate the paper. Text leaked from figures and tables, funding notes, maths fragments and verb phrases are filtered out.
- **Result:** the rules find 24% of the terms the model lists. Most of the rest are concepts the paper never defines in so many words, such as "policy", "reward" or "behavior cloning", which the model explains from general knowledge.
- **So both run:**
  - When a paper is parsed, the rule glossary is saved at once. Underlines appear before any map is built, with no model set up, and when the model fails.
  - When a map is built, the model is told which terms the paper already defines and writes only the missing ones. Its glossary is recorded as `rules + <model>`.
  - The reader keeps looking for the model's additions while only the rule glossary is there.

## Cited works: the model stays in charge

- `rules/references.py` judges each cited work without a model:
  - **Role** comes from cue words around the citation ("we adopt", "unlike", "outperforms") and the sections that cite it.
  - **Importance** comes from how often, and where, it is cited.
  - **Short names** that the results compare by name are followed, even where the work is not cited again: "IBC", "LSTM-GMM", "ByteNet".
  - **Lanes** are named by a phrase several titles share.
- **Result:** of the up to 14 works shown, the rules pick 62% of the model's. They agree with its role (builds on, departs from, compared with, background) on 51%. Telling "builds on" from "compared with" from a citation sentence is a reading judgement that cue words do not capture.
- **So the model keeps the cited-works stage.** The rules:
  - judge the works when the model fails, where before the map lost its cited works;
  - attach a work to the map point that quotes its citing sentence when the model leaves that out.

## Checking map points: rules, then entailment, then the judge

- `rules/verify.py` settles what code can:
  - A number the point states that its quote does not is flagged, written as digits or as "twice", "half" or "triple". Theorem and table numbers are not counted as claims.
  - A point that turns a direction ("faster" against "slower"), drops a negation or adds a strong word ("always", "proves") is held back for a judge.
  - Word overlap never verifies such a point on its own.
- `rules/nli.py` runs `cross-encoder/nli-deberta-v3-base` from Hugging Face (Apache-2.0), on the CPU through ONNX Runtime:
  - the int8 build for AVX2, 244 MB, pinned to one revision;
  - about 90 ms a pair on this machine;
  - `make models` fetches it into `data/models`.

  It decides whether the quote entails the label, or else the summary.
  - Pairs are scored one at a time. Padding a batch shifted this quantized model's scores by up to 0.7, and unpadded single pairs were faster anyway.
  - The model alone would verify "Uses half the memory" against "needs twice the memory", which is why the number rules run first.
- **Order:**
  1. Rules first.
  2. Then entailment: 0.7 or more, with no sign of contradiction, verifies.
  3. Only the rest go to the judge model.
  4. With no judge, or when it fails, the rest are marked partial with "Not clearly stated in the cited text", not failed.
- **Result on the 354 stored points:** 70% are settled without the judge, agreeing with its verdicts 88% of the time. A 150-point map needs about two judge calls instead of six.
  - Most disagreements are numbers the judge let through. Its own notes often say they come from a sentence the point does not cite.
  - The rest are summaries that overstate slightly, which entailment misses and the judge catches.
- Without the model files, maps are checked as before, by rules and the judge.

## Next, not built yet

- **Section pass, partly extractive.** Results and their numbers can be found by code: sentences with metrics, comparisons and cue phrases ("we propose", "our results show", "a limitation"), ranked by position and TextRank. The model would then only label and summarise a shortlist rather than read every part. Expected to cut the largest stage's input by about half; it needs the same comparison against stored maps before switching.
- **Map skeleton from the paper's structure.** Section roles (introduction, method, results, discussion) already give the branches. The synthesis step could place points by the section they quote and only merge and relate them, a smaller task.
- **Faster answers to questions.**
  - Retrieve the sentences that answer best and show them at once, before the model's answer streams in.
  - Answer "what was the score on X" style questions straight from the metric table the map already holds.
- **Cache by content.** Key each stage's output by a hash of its input and prompt version. Rebuilding a map after a small change, or retrying after a failure, then skips the stages whose input did not change.

## Update, 2026-12-15: a draft first

Measured on 7 papers with the local model, output tokens split: section pass 61%, synthesis 19%, verify 12%, cited works 8%. The views (mind map, layers, argument, depth stack, citations) all read one graph, so building one view alone saves nothing. Instead the map is saved as a draft (`provenance.draft`) as soon as it is organised, about 80% of the way through, and the reader can open it while checking and cited works run. The finished map replaces the draft under the same version, so edits and wordings made on the draft stay.

## Update, 2026-12-15: the extractive section pass, measured

Built as an option (`extract_graph(shortlist=True)`, `python -m paprish_api.evaluate --shortlist`), not adopted. Code ranks each part's sentences (TextRank, cue phrases, numbers and comparisons, figure mentions, position, length and rarity) and the model reads only the top 40%. On the 20 papers with maps, that keeps 63% of the sentences the current section pass cites, against 53% for a random 40%; a search over 400 weightings did no better. Input falls to about 3% of today's, but locally most input is already served from the prompt cache and output tokens dominate the time. Losing a third of the cited points runs against the 0.90 coverage goal, so the full read stays the default until an eval run says otherwise.

# 019: Measuring how much of a paper a map holds

Date: 12 December 2026. Status: built.

SPEC section 8 asks for a number behind the product's claim that a map gives most of a paper's understanding. `make eval` produces it for every paper in the library that has a map, and writes a report to `eval/reports/`.

## How it works

- **Questions.** For each paper the eval model writes up to eight questions in each of five kinds: gist, method, numbers, limits and prior work. Each has a short reference answer and the sentence ids it rests on; a question whose ids are not in the paper is dropped, and a kind that comes back with fewer than half its questions is asked once more. Questions are saved in `eval/questions/<paper>.json` and reused, so runs compare; `--new-questions` writes fresh ones.
- **Answers.** The same questions are answered twice: once from the map rendered as an outline (labels, summaries, metrics, facts, quotes and relations, nothing else), once from the full text. An answer the material does not give is "Not stated" and never earns credit.
- **Grades.** The eval model grades each answer against the reference: 1, 0.5 or 0.
- **Coverage** is map accuracy over full-text accuracy, pooled over pipeline-built maps. The hand-built sample map is listed but not counted.
- **Faithfulness** is the share of sourced topics whose quote verifies. **Glance words** counts the words on the map when it first opens.

## The golden set

`make eval-review` walks the questions no person has checked yet, showing each with its reference answer and the sentences it cites: keep, edit the question or the answer, drop, or skip. Reviewed questions are marked, and the report gives coverage over them separately, since the SPEC's target is set on reviewed questions.

## Comparing runs

Each report is compared with the one before it, paper by paper, on papers whose question set is unchanged. A fall in coverage or verified share of more than 0.02 is named at the top. For coverage the bar is never below two questions' worth, about 2 / (questions answered from the full text): the local judge changes one or two grades in 24 between runs of an unchanged map, which moves a small paper by up to 0.09. SPEC section 8 says such a change does not merge; with no CI in a local-first project (decision 005), the report is where that rule is checked.

`make eval ARGS=--fresh` tries a pipeline change before it reaches the library. It builds each map with the working code, scores it, and saves nothing, so the maps in the app stay as they were. It compares the result with the last report on the saved maps. Full-text answers come from that report when the same model wrote them and a paper's questions are unchanged, so only the map side is asked again. Its reports end in `-fresh` and never become the baseline.

## Choices

- **One model for questions, answers and grades:** the one chosen in Settings, through an `eval` stage, so the evaluation costs nothing on a local model. A stronger judge can be set for the `eval` stage alone if grades look unreliable.
- **Whole paper in one request.** Questions and full-text answers need the whole paper. A paper too long for the model's context is reported as not evaluated rather than stopping the run.
- **Review in the terminal**, not in the app: it is a maintainer's task, done rarely, and the question files stay plain JSON that can also be edited by hand.

"""`make eval`: coverage, faithfulness and glance budget for every map in the library, written to eval/reports.

`make eval-review`: walk the saved questions a person has not checked yet, to build the golden set."""

import argparse
import asyncio
import json
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

from papergraph import PaperGraph
from paprish_api import db
from paprish_api.config import get_settings
from paprish_api.papers.library import MODEL_SETTING
from paprish_api.stores import Stores
from paprish_llm import ModelSelector, Stage
from paprish_pipeline.evaluate import PaperResult, QuestionSet, evaluate_paper, generate_questions
from paprish_pipeline.evaluate.models import CATEGORIES, Question

ROOT = Path("eval")
HAND_BUILT = "hand-built"
# Smaller moves are noise between runs of the same model.
DROP = 0.02


def _pct(x: float) -> str:
    return f"{x * 100:.0f}%"


def _ratio(x: float | None) -> str:
    return "n/a" if x is None else f"{x:.2f}"


def _pooled(results: list[PaperResult]) -> float | None:
    built = [r for r in results if r.graph_model != HAND_BUILT]
    g = sum(r.graph_accuracy * r.questions for r in built)
    t = sum(r.text_accuracy * r.questions for r in built)
    return g / t if t else None


def drops(results: list[PaperResult], previous: list[PaperResult]) -> list[str]:
    """What fell since the last report, on the same questions: by SPEC section 8, such a change does not merge."""
    was = {r.paper_id: r for r in previous}
    pairs = [
        (r, was[r.paper_id])
        for r in results
        if r.paper_id in was and r.questions_from and r.questions_from == was[r.paper_id].questions_from
    ]
    out: list[str] = []
    now, before = _pooled([r for r, _ in pairs]), _pooled([p for _, p in pairs])
    if now is not None and before is not None and now < before - DROP:
        out.append(f"Pipeline coverage fell from {before:.2f} to {now:.2f}.")
    for r, p in pairs:
        if r.coverage is not None and p.coverage is not None and r.coverage < p.coverage - DROP:
            out.append(f"{r.title}: coverage fell from {p.coverage:.2f} to {r.coverage:.2f}.")
        if r.verified_share < p.verified_share - DROP:
            out.append(f"{r.title}: verified fell from {_pct(p.verified_share)} to {_pct(r.verified_share)}.")
    return out


def report_markdown(
    results: list[PaperResult],
    judge: str,
    started: datetime,
    previous: tuple[str, list[PaperResult]] | None = None,
    skipped: list[str] | None = None,
) -> str:
    built = [r for r in results if r.graph_model != HAND_BUILT]
    pooled = _pooled(results)
    reviewed = sum(r.reviewed for r in built)
    golden_g = sum(i.graph_score for r in built for i in r.items if i.reviewed)
    golden_t = sum(i.text_score for r in built for i in r.items if i.reviewed)
    lines = [
        f"# Evaluation, {started:%d %B %Y %H:%M} UTC",
        "",
        f"Questions, answers and grades by `{judge}`. Coverage is map-only accuracy over full-text accuracy.",
        "",
        f"**Pipeline maps: coverage {pooled or 0:.2f}** over {len(built)} papers"
        f" (target 0.90). Hand-built maps are listed but not counted.",
        "",
        f"Golden set: {reviewed} of {sum(r.questions for r in built)} questions reviewed by a person"
        + (f", coverage {golden_g / golden_t:.2f}." if golden_t else ". Run `make eval-review` to review them."),
    ]
    if previous:
        fell = drops(results, previous[1])
        lines += [
            "",
            f"Against the last report ({previous[0]}), on unchanged questions: "
            + ("nothing fell." if not fell else ""),
        ]
        lines += [f"- **{f}**" for f in fell]
    lines += [
        "",
        "| Paper | Map by | Questions | Reviewed | Map | Full text | Coverage | Verified | Glance words | Topics |",
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for r in results:
        lines.append(
            f"| {r.title} | {r.graph_model} | {r.questions} | {r.reviewed} | {_pct(r.graph_accuracy)}"
            f" | {_pct(r.text_accuracy)} | {_ratio(r.coverage)} | {_pct(r.verified_share)}"
            f" | {r.glance_words} | {r.nodes} |"
        )
    if skipped:
        lines += ["", "Not evaluated, the model failed:", *[f"- {x}" for x in skipped]]
    cats = [c for c in CATEGORIES if any(c in r.by_category for r in built)]
    if cats:
        lines += ["", "## Coverage by kind of question", "", "| Paper | " + " | ".join(cats) + " |"]
        lines.append("| --- " * (len(cats) + 1) + "|")
        for r in built:
            cells = [f"{r.by_category[c]:.2f}" if c in r.by_category else "n/a" for c in cats]
            lines.append(f"| {r.title} | " + " | ".join(cells) + " |")
    lines += ["", "## What the maps missed", "", "Questions the full text answered and the map did not.", ""]
    for r in built:
        missed = [i for i in r.items if i.text_score > i.graph_score]
        if not missed:
            continue
        lines += [f"### {r.title}", ""]
        for i in missed:
            lines.append(f"- **{i.category}**: {i.question} Expected: {i.reference.rstrip('.')}. Map: {i.graph_answer}")
        lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def last_report(before: str) -> tuple[str, list[PaperResult]] | None:
    """The newest report written before `before`, a report file stem."""
    stems = sorted(p for p in (ROOT / "reports").glob("*.json") if p.stem < before)
    if not stems:
        return None
    data = json.loads(stems[-1].read_text())
    return stems[-1].stem, [PaperResult.model_validate(r) for r in data["papers"]]


async def main(paper_ids: list[str], new_questions: bool, per_category: int) -> Path:
    settings = get_settings()
    pool = await db.connect(settings.database_url)
    stores = Stores.open(pool, settings.data_dir)
    # The model chosen in the app's settings, so questions and grades come from the same model as the maps.
    ref = await stores.settings.get(MODEL_SETTING)
    selector = ModelSelector(stores.connections.settings(ref))
    judge = str(selector.spec(Stage.EVAL).ref)
    started = datetime.now(UTC)
    (ROOT / "questions").mkdir(parents=True, exist_ok=True)
    (ROOT / "reports").mkdir(parents=True, exist_ok=True)
    try:
        papers = [p for p in await stores.papers.search() if p.graph_version and p.has_document]
        if paper_ids:
            papers = [p for p in papers if p.id in paper_ids]
        results: list[PaperResult] = []
        skipped: list[str] = []
        for p in papers:
            doc = await stores.papers.document(p.id)
            raw = await stores.maps.get(p.id)
            if doc is None or raw is None:
                continue
            graph = PaperGraph.model_validate(raw)
            versions = await stores.maps.versions(p.id)
            path = ROOT / "questions" / f"{p.id}.json"
            try:
                if path.exists() and not new_questions:
                    qset = QuestionSet.model_validate_json(path.read_text())
                else:
                    print(f"{p.title}: writing questions", flush=True)
                    qset = await generate_questions(doc, p.id, selector, per_category)
                    path.write_text(qset.model_dump_json(indent=2) + "\n")
                print(f"{p.title}: {len(qset.questions)} questions, answering and grading", flush=True)
                result = await evaluate_paper(doc, graph, qset, selector, versions[0].model if versions else None)
            # One paper the model cannot handle must not cost the others their results.
            except Exception as e:
                print(f"{p.title}: skipped, {e}", flush=True)
                skipped.append(f"{p.title}: {e}")
                continue
            print(f"{p.title}: coverage {_ratio(result.coverage)}", flush=True)
            results.append(result)
    finally:
        await pool.close()

    stem = ROOT / "reports" / f"{started:%Y-%m-%d-%H%M}"
    previous = last_report(stem.name)
    stem.with_suffix(".json").write_text(
        json.dumps(
            {"started": started.isoformat(), "judge": judge, "papers": [r.model_dump(mode="json") for r in results]},
            indent=2,
        )
        + "\n"
    )
    stem.with_suffix(".md").write_text(report_markdown(results, judge, started, previous, skipped))
    return stem.with_suffix(".md")


def review_question(q: Question, quotes: list[str], ask: Callable[[str], str] = input) -> Question | None:
    """Shows one question and returns it reviewed, edited, or None to drop it; Ctrl-D stops."""
    print(f"\n[{q.category}] {q.question}\nAnswer: {q.answer}")
    for quote in quotes:
        print(f"  > {quote}")
    while True:
        choice = ask("Keep (k), edit question (q), edit answer (a), drop (d), skip (s): ").strip().lower()
        if choice == "k":
            return q.model_copy(update={"reviewed": True})
        if choice == "q":
            q = q.model_copy(update={"question": ask("Question: ").strip() or q.question})
        elif choice == "a":
            q = q.model_copy(update={"answer": ask("Answer: ").strip() or q.answer})
        elif choice == "d":
            return None
        elif choice == "s":
            return q


async def review(paper_ids: list[str]) -> None:
    settings = get_settings()
    pool = await db.connect(settings.database_url)
    stores = Stores.open(pool, settings.data_dir)
    try:
        for path in sorted((ROOT / "questions").glob("*.json")):
            qset = QuestionSet.model_validate_json(path.read_text())
            if paper_ids and qset.paper_id not in paper_ids:
                continue
            left = [q for q in qset.questions if not q.reviewed]
            if not left:
                continue
            doc = await stores.papers.document(qset.paper_id)
            text = {s.id: s.text for s in doc.sentences} if doc else {}
            print(f"\n== {qset.title}: {len(left)} of {len(qset.questions)} to review")
            decided: dict[str, Question | None] = {}
            try:
                for q in left:
                    decided[q.id] = review_question(q, [text[e] for e in q.evidence if e in text])
            finally:
                kept = [decided.get(q.id, q) for q in qset.questions]
                questions = [q for q in kept if q is not None]
                path.write_text(qset.model_copy(update={"questions": questions}).model_dump_json(indent=2) + "\n")
    except EOFError:
        print("\nStopped; answers so far are saved.")
    finally:
        await pool.close()


def cli() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("papers", nargs="*", help="paper ids; all papers with a map when left out")
    parser.add_argument("--new-questions", action="store_true", help="write fresh questions over the saved ones")
    parser.add_argument("--per-category", type=int, default=8)
    parser.add_argument("--review", action="store_true", help="review saved questions instead of running")
    args = parser.parse_args()
    if args.review:
        asyncio.run(review(args.papers))
    else:
        print(asyncio.run(main(args.papers, args.new_questions, args.per_category)))


if __name__ == "__main__":
    cli()
